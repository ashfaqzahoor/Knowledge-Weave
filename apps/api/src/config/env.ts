import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().min(1).default("0.0.0.0"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  WEB_ORIGIN: z.url().default("http://localhost:5173"),
  DATABASE_URL: z.string().min(1),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  REASONING_PROVIDER: z.enum(["disabled", "deterministic", "ollama"]).default("disabled"),
  REASONING_MAX_AMBIGUOUS_CASES: z.coerce.number().int().min(0).max(25).default(8),
  OLLAMA_BASE_URL: z.url().default("http://127.0.0.1:11434"),
  OLLAMA_MODEL: z.string().trim().min(1).max(160).default("qwen2.5:3b"),
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(8_000),
});

export type Environment = z.infer<typeof environmentSchema>;
export type AppEnvironment = Pick<
  Environment,
  "NODE_ENV" | "API_HOST" | "API_PORT" | "WEB_ORIGIN" | "DATABASE_URL" | "LOG_LEVEL"
>;

export function parseEnvironment(environment: NodeJS.ProcessEnv): Environment {
  return environmentSchema.parse(environment);
}
