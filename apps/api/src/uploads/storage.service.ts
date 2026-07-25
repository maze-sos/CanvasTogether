import {
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { Injectable, Logger } from "@nestjs/common";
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
import { env } from "../env";

/**
 * The ONLY place the S3 SDK is touched. Locally this points at MinIO; in
 * production at Cloudflare R2 — swapping providers is a config change.
 * Outbound calls are wrapped in timeout + retry + circuit breaker.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3 = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
    forcePathStyle: true, // required by MinIO; harmless for R2
  });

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

  /**
   * ContentLength is part of the signature: the URL only accepts a body of
   * exactly the validated size — a client can't claim 1 KB and upload 5 GB.
   */
  async presignPut(key: string, mime: string, size: number): Promise<string> {
    return this.policy.execute(() =>
      getSignedUrl(
        this.s3,
        new PutObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: key,
          ContentType: mime,
          ContentLength: size,
        }),
        { expiresIn: 300, unhoistableHeaders: new Set(["content-length"]) },
      ),
    );
  }

  publicUrl(key: string): string {
    return `${env.S3_PUBLIC_URL}/${key}`;
  }

  async healthy(): Promise<boolean> {
    try {
      await this.policy.execute(() =>
        this.s3.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET })),
      );
      return true;
    } catch (err) {
      this.logger.warn(`storage health failed: ${(err as Error).message}`);
      return false;
    }
  }
}
