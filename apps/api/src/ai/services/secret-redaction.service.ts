export interface RedactionResult {
  redactedText: string;
  redactionCount: number;
  categories: string[];
}

interface RedactionRule {
  category: string;
  pattern: RegExp;
  replace: (...args: string[]) => string;
}

const REDACTED_SECRET = '[REDACTED_SECRET]';
const REDACTED_PRIVATE_KEY = '[REDACTED_PRIVATE_KEY]';
const REDACTED_CONNECTION_STRING = '[REDACTED_CONNECTION_CREDENTIAL]';

/**
 * High-confidence secret redaction rules applied BEFORE any source snippet or metadata
 * is included in a prompt sent to an external AI provider.
 *
 * Limitations: Heuristic pattern and assignment-based matching cannot guarantee detection
 * of every custom, obfuscated, split, or low-entropy secret format.
 */
const REDACTION_RULES: RedactionRule[] = [
  // PEM-encoded private keys
  {
    category: 'private_key',
    pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => REDACTED_PRIVATE_KEY,
  },
  // Database / service connection URIs containing embedded credentials
  {
    category: 'database_url',
    pattern:
      /\b(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/([^:/\s'"]+):([^@/\s'"]+)@/gi,
    replace: (_match, scheme: string, user: string) =>
      `${scheme}://${user}:${REDACTED_CONNECTION_STRING}@`,
  },
  // AWS access key IDs
  {
    category: 'aws_access_key',
    pattern: /\b(AKIA|ASIA|AROA|AIDA)[0-9A-Z]{16}\b/g,
    replace: () => '[REDACTED_AWS_ACCESS_KEY]',
  },
  // Google API keys (AIza...)
  {
    category: 'google_api_key',
    pattern: /\bAIza[0-9A-Za-z\-_]{35}\b/g,
    replace: () => '[REDACTED_GOOGLE_API_KEY]',
  },
  // OpenAI / Stripe / generic sk- keys
  {
    category: 'api_key_prefix',
    pattern: /\b(sk-(?:live|test|proj|ant-api\d+-)?[A-Za-z0-9\-_]{16,})\b/g,
    replace: () => REDACTED_SECRET,
  },
  // GitHub tokens (classic, fine-grained, OAuth, server/refresh)
  {
    category: 'github_token',
    pattern: /\b(gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
    replace: () => '[REDACTED_GITHUB_TOKEN]',
  },
  // Slack tokens
  {
    category: 'slack_token',
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
    replace: () => '[REDACTED_SLACK_TOKEN]',
  },
  // JWT tokens (three base64url segments starting with eyJ)
  {
    category: 'jwt_token',
    pattern: /\beyJ[A-Za-z0-9\-_]{10,}\.eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\b/g,
    replace: () => '[REDACTED_JWT]',
  },
  // Bearer authorization headers
  {
    category: 'bearer_token',
    pattern: /(Authorization\s*[:=]\s*['"]?Bearer\s+)([A-Za-z0-9\-._~+/]+=*)/gi,
    replace: (_match, prefix: string) => `${prefix}${REDACTED_SECRET}`,
  },
  // Conservative assignment-based redaction for sensitive variable/property names
  {
    category: 'sensitive_assignment',
    pattern:
      /(\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|jwt[_-]?secret|secret[_-]?key|private[_-]?key|aws[_-]?secret[_-]?access[_-]?key|password|passwd|pwd|db[_-]?pass(?:word)?|token)\b\s*[:=]\s*)(['"`])((?:\\.|(?!\2).)+)\2/gi,
    replace: (_match, prefix: string, quote: string, value: string) => {
      // Avoid double-redacting already redacted placeholders or tiny dummy values like ""
      if (value.startsWith('[REDACTED_') || value.length < 4) {
        return _match;
      }
      return `${prefix}${quote}${REDACTED_SECRET}${quote}`;
    },
  },
  // Dotenv-style KEY=VALUE lines for sensitive names
  {
    category: 'env_assignment',
    pattern:
      /^([ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:API_KEY|ACCESS_TOKEN|AUTH_TOKEN|CLIENT_SECRET|JWT_SECRET|SECRET_KEY|PRIVATE_KEY|PASSWORD|PASSWD|DB_PASS)[A-Z0-9_]*\s*=\s*)([^\s#'"`][^\r\n]*)/gm,
    replace: (_match, prefix: string, value: string) => {
      if (value.startsWith('[REDACTED_') || value.startsWith('$')) {
        return _match;
      }
      return `${prefix}${REDACTED_SECRET}`;
    },
  },
];

/**
 * Redacts high-confidence secrets from arbitrary code or metadata text.
 * If Semgrep metadata indicates a secret rule, redacts quoted string literals aggressively
 * inside the flagged text as an extra safeguard.
 */
export function redactSecrets(
  input: string,
  options?: { isSecretFinding?: boolean },
): RedactionResult {
  let output = input;
  let redactionCount = 0;
  const matchedCategories = new Set<string>();

  for (const rule of REDACTION_RULES) {
    // Reset lastIndex defensively for global regexes.
    rule.pattern.lastIndex = 0;
    output = output.replace(rule.pattern, (...args) => {
      const fullMatch = args[0] as string;
      const replacement = rule.replace(...(args.slice(0, -2) as string[]));
      if (replacement !== fullMatch) {
        redactionCount += 1;
        matchedCategories.add(rule.category);
      }
      return replacement;
    });
  }

  // Extra conservative redaction when Semgrep itself flagged this as a secret/credential rule.
  if (options?.isSecretFinding) {
    const literalPattern = /(['"`])((?:\\.|(?!\1).){8,})\1/g;
    output = output.replace(literalPattern, (match, quote: string, val: string) => {
      if (val.startsWith('[REDACTED_')) {
        return match;
      }
      redactionCount += 1;
      matchedCategories.add('semgrep_secret_metadata');
      return `${quote}${REDACTED_SECRET}${quote}`;
    });
  }

  return {
    redactedText: output,
    redactionCount,
    categories: Array.from(matchedCategories),
  };
}

export function isSecretFindingMetadata(
  ruleId: string,
  metadata: Record<string, unknown> | null,
): boolean {
  const lowerRule = ruleId.toLowerCase();
  if (
    lowerRule.includes('secret') ||
    lowerRule.includes('credential') ||
    lowerRule.includes('api-key') ||
    lowerRule.includes('password') ||
    lowerRule.includes('hardcoded')
  ) {
    return true;
  }

  if (metadata) {
    const category = typeof metadata.category === 'string' ? metadata.category.toLowerCase() : '';
    const cwe = Array.isArray(metadata.cwe)
      ? metadata.cwe.join(' ').toLowerCase()
      : typeof metadata.cwe === 'string'
        ? metadata.cwe.toLowerCase()
        : '';
    if (category.includes('secret') || cwe.includes('cwe-798') || cwe.includes('cwe-259')) {
      return true;
    }
  }

  return false;
}
