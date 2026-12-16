import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every `secrets.<NAME>` referenced in `.github/workflows/*.yml` (other than `GITHUB_TOKEN`)
 * must be registered here, documented in `docs/credential-lifecycle.md`, and—unless
 * automatically rotated, temporary rotation-only, unprovisioned optional, or non-token config—
 * have its expiry/rotation variable checked by `tools/check-credential-expiry.mjs`.
 */
export const secretInventory = {
  CLOUDFLARE_API_TOKEN: {
    classification: 'tracked',
    expiryVars: ['STAGING_DEPLOY_TOKEN_EXPIRES_ON', 'PRODUCTION_DEPLOY_TOKEN_EXPIRES_ON'],
  },
  STAGING_ACCESS_CLIENT_ID: {
    classification: 'tracked',
    expiryVars: ['STAGING_ACCESS_TOKEN_EXPIRES_ON'],
  },
  STAGING_ACCESS_CLIENT_SECRET: {
    classification: 'tracked',
    expiryVars: ['STAGING_ACCESS_TOKEN_EXPIRES_ON'],
  },
  CLOUDFLARE_PREVIEW_API_TOKEN: {
    classification: 'tracked',
    expiryVars: ['PREVIEW_DEPLOY_TOKEN_EXPIRES_ON'],
  },
  SECURITY_ALERTS_TOKEN: {
    classification: 'tracked',
    expiryVars: ['SECURITY_ALERTS_TOKEN_EXPIRES_ON'],
  },
  AUTOMATED_PR_APP_PRIVATE_KEY: {
    classification: 'tracked',
    expiryVars: ['AUTOMATED_PR_APP_KEY_ROTATE_BY'],
  },
  CLOUDFLARE_CANDIDATE_API_TOKEN: {
    classification: 'rotation-candidate',
    expiryVars: [],
  },
  STAGING_CANDIDATE_ACCESS_CLIENT_ID: {
    classification: 'rotation-candidate',
    expiryVars: [],
  },
  STAGING_CANDIDATE_ACCESS_CLIENT_SECRET: {
    classification: 'rotation-candidate',
    expiryVars: [],
  },
  CLOUDFLARE_ACCESS_READ_TOKEN: {
    classification: 'tracked',
    expiryVars: ['CLOUDFLARE_ACCESS_READ_TOKEN_EXPIRES_ON'],
  },
  CLOUDFLARE_ACCOUNT_ID: {
    classification: 'non-secret-config',
    expiryVars: [],
  },
  STAGING_APPROVED_EMAIL: {
    classification: 'non-secret-config',
    expiryVars: [],
  },
};

const trackedSecretRef = /\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)\b/g;
const dynamicSecretRef = /\bsecrets\s*\[/;

export function findWorkflowSecrets(workflowsDir = '.github/workflows') {
  const referenced = new Set();
  const dynamicFiles = [];
  for (const file of readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name))) {
    const content = readFileSync(join(workflowsDir, file), 'utf8');
    if (dynamicSecretRef.test(content)) dynamicFiles.push(file);
    for (const match of content.matchAll(trackedSecretRef)) {
      if (match[1] !== 'GITHUB_TOKEN') referenced.add(match[1]);
    }
  }
  return { referenced: [...referenced].sort(), dynamicFiles };
}

function readWiredExpiryVars(expiryWorkflowPath) {
  const text = readFileSync(expiryWorkflowPath, 'utf8').replaceAll('\r\n', '\n');
  const match =
    /Evaluate recorded expiry dates without accessing credentials\s*\n\s*env:\s*\n([\s\S]*?)\n\s*run:\s*node tools\/check-credential-expiry\.mjs/.exec(
      text,
    );
  const vars = new Set();
  if (!match) return vars;
  for (const line of match[1].split('\n')) {
    const entry = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(line);
    if (entry) vars.add(entry[1]);
  }
  return vars;
}

export function validateSecretInventory({
  workflowsDir = '.github/workflows',
  expiryWorkflowPath = '.github/workflows/credential-expiry.yml',
  expiryScriptPath = 'tools/check-credential-expiry.mjs',
  lifecycleDocPath = 'docs/credential-lifecycle.md',
} = {}) {
  const errors = [];
  const { referenced, dynamicFiles } = findWorkflowSecrets(workflowsDir);
  if (dynamicFiles.length) {
    errors.push(`Dynamic secrets[...] lookup found in: ${dynamicFiles.join(', ')}`);
  }

  const wiredExpiryVars = readWiredExpiryVars(expiryWorkflowPath);
  const expiryScript = readFileSync(expiryScriptPath, 'utf8');
  const lifecycleDoc = readFileSync(lifecycleDocPath, 'utf8');

  for (const name of referenced) {
    if (!Object.hasOwn(secretInventory, name)) {
      errors.push(`Unrecorded workflow secret: ${name}`);
    }
  }

  for (const [name, entry] of Object.entries(secretInventory)) {
    if (!referenced.includes(name)) {
      errors.push(`Stale secretInventory entry not referenced in workflows: ${name}`);
    }
    if (!lifecycleDoc.includes(name)) {
      errors.push(`Secret ${name} is missing from ${lifecycleDocPath}`);
    }
    if (entry.classification === 'tracked') {
      if (!entry.expiryVars.length) {
        errors.push(`Tracked secret ${name} has no expiryVars configured`);
      }
      for (const expiryVar of entry.expiryVars) {
        if (!wiredExpiryVars.has(expiryVar)) {
          errors.push(
            `Expiry variable ${expiryVar} for ${name} is not wired in ${expiryWorkflowPath}`,
          );
        }
        if (!expiryScript.includes(`env.${expiryVar}`)) {
          errors.push(
            `Expiry variable ${expiryVar} for ${name} is not checked in ${expiryScriptPath}`,
          );
        }
        if (!lifecycleDoc.includes(expiryVar)) {
          errors.push(
            `Expiry variable ${expiryVar} for ${name} is not documented in ${lifecycleDocPath}`,
          );
        }
      }
    }
  }

  return { ok: errors.length === 0, errors, referenced };
}
