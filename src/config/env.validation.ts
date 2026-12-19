import { Environment, envSchema } from "./env.schema.js";


export function validateEnv(
  config: Record<string, unknown>,
): Environment {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    const errors = result.error.issues.map((issue) => {
      const field = issue.path.join('.');

      return `- ${field}: ${issue.message}`;
    });

    throw new Error(
      [
        'Environment configuration validation failed:',
        ...errors,
      ].join('\n'),
    );
  }

  return result.data;
}