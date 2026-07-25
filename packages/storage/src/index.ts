import {
  DeleteObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  circuitBreaker,
  ConsecutiveBreaker,
  ExponentialBackoff,
  handleAll,
  retry,
  timeout,
  TimeoutStrategy,
  wrap,
} from "cockatiel";

/**
 * The only place the S3 SDK is touched. Locally this points at MinIO; in
 * production at Cloudflare R2 — swapping providers is a config change.
 *
 * It lives in a package rather than in the API because the worker also needs it
 * (garbage-collecting objects whose upload was never confirmed), and a second
 * copy of the client config is how the two drift apart.
 *
 * Outbound calls are wrapped in timeout + retry + circuit breaker. Note that
 * presigning is local crypto, so for that call the policy mostly guards against
 * pathological CPU stalls; the network-bound calls are head/delete/health.
 */
export interface ObjectStoreConfig {
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
  publicUrl: string;
}

export interface ObjectHead {
  size: number;
  mime?: string;
}

export class ObjectStore {
  private readonly s3: S3Client;

  private readonly policy = wrap(
    retry(handleAll, {
      maxAttempts: 3,
      backoff: new ExponentialBackoff({ initialDelay: 200 }),
    }),
    circuitBreaker(handleAll, {
      halfOpenAfter: 10_000,
      breaker: new ConsecutiveBreaker(5),
    }),
    timeout(3_000, TimeoutStrategy.Aggressive),
  );

  constructor(private readonly config: ObjectStoreConfig) {
    this.s3 = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      credentials: {
        accessKeyId: config.accessKey,
        secretAccessKey: config.secretKey,
      },
      forcePathStyle: true, // required by MinIO; harmless for R2
    });
  }

  /**
   * ContentLength is part of the signature: the URL only accepts a body of
   * exactly the validated size — a client can't claim 1 KB and upload 5 GB.
   */
  async presignPut(key: string, mime: string, size: number): Promise<string> {
    return this.policy.execute(() =>
      getSignedUrl(
        this.s3,
        new PutObjectCommand({
          Bucket: this.config.bucket,
          Key: key,
          ContentType: mime,
          ContentLength: size,
        }),
        { expiresIn: 300, unhoistableHeaders: new Set(["content-length"]) },
      ),
    );
  }

  /** @returns null when the object does not exist. */
  async head(key: string): Promise<ObjectHead | null> {
    try {
      const out = await this.policy.execute(() =>
        this.s3.send(
          new HeadObjectCommand({ Bucket: this.config.bucket, Key: key }),
        ),
      );
      return { size: out.ContentLength ?? 0, mime: out.ContentType };
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } })
        .$metadata?.httpStatusCode;
      if (status === 404 || (err as Error).name === "NotFound") return null;
      throw err;
    }
  }

  /** Deleting a missing object is a success, matching S3's own semantics. */
  async delete(key: string): Promise<void> {
    await this.policy.execute(() =>
      this.s3.send(
        new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }),
      ),
    );
  }

  publicUrl(key: string): string {
    return `${this.config.publicUrl}/${key}`;
  }

  async healthy(): Promise<boolean> {
    try {
      await this.policy.execute(() =>
        this.s3.send(new HeadBucketCommand({ Bucket: this.config.bucket })),
      );
      return true;
    } catch {
      return false;
    }
  }
}
