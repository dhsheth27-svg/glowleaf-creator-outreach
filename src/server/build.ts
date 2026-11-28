import { env, missingEnv } from "./env";

// What the footer and /api/health show about this deployment (SPEC §15.4, §16.1).
export function buildInfo() {
  const commit = env.VERCEL_GIT_COMMIT_SHA ?? null;
  const repo = env.GITHUB_REPO_URL ?? null;
  return {
    commit,
    shortCommit: commit ? commit.slice(0, 7) : "local",
    commitUrl: commit && repo ? `${repo.replace(/\/$/, "")}/commit/${commit}` : null,
    repo,
    emailTransport: env.EMAIL_TRANSPORT,
    missingEnv,
  };
}
