import { Injectable, Logger } from "@nestjs/common";
import { ObjectStore } from "@rcic/storage";
import { env } from "../env";

/**
 * Nest-facing wrapper around @rcic/storage — the S3 client, its presigning and
 * its timeout/retry/circuit-breaker policy all live in that package so the
 * worker's asset GC shares exactly one implementation.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly store = new ObjectStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKey: env.S3_ACCESS_KEY,
    secretKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
    publicUrl: env.S3_PUBLIC_URL,
  });

  async presignPut(key: string, mime: string, size: number): Promise<string> {
    return this.store.presignPut(key, mime, size);
  }

  /** @returns null when the object does not exist. */
  async head(key: string) {
    return this.store.head(key);
  }

  publicUrl(key: string): string {
    return this.store.publicUrl(key);
  }

  async healthy(): Promise<boolean> {
    const ok = await this.store.healthy();
    if (!ok) this.logger.warn("storage health check failed");
    return ok;
  }
}
