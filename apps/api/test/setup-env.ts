/**
 * Runs before any test module is imported.
 *
 * `@rcic/db` constructs its PrismaClient at import time, and imports are
 * hoisted — so without loading the environment here first, a spec that imports
 * prisma before it imports the app would get a client with no DATABASE_URL.
 */
import * as dotenv from "dotenv";
import { resolve } from "path";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config();
