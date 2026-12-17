export interface PasswordChecks {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasDigit: boolean;
  hasSpecial: boolean;
  notContainsUsername: boolean;
  notCommonWeak: boolean;
}

export interface PasswordStrength {
  score: number; // 0..5
  label: "Very Weak" | "Weak" | "Fair" | "Strong" | "Very Strong";
  checks: PasswordChecks;
  isValid: boolean;
}

const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password123",
  "password123!",
  "12345678",
  "123456789",
  "qwerty123",
  "admin123",
  "letmein123",
  "welcome123",
]);

export function evaluatePasswordStrength(
  password: string,
  username?: string
): PasswordStrength {
  const cleanUser = (username || "").trim().toLowerCase();
  const checks: PasswordChecks = {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasDigit: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
    notContainsUsername:
      cleanUser.length < 3 || !password.toLowerCase().includes(cleanUser),
    notCommonWeak: !COMMON_WEAK_PASSWORDS.has(password.trim().toLowerCase()),
  };

  const basePassed = [
    checks.minLength,
    checks.hasUpper,
    checks.hasLower,
    checks.hasDigit,
    checks.hasSpecial,
  ].filter(Boolean).length;

  const isValid =
    checks.minLength &&
    checks.hasUpper &&
    checks.hasLower &&
    checks.hasDigit &&
    checks.hasSpecial &&
    checks.notContainsUsername &&
    checks.notCommonWeak;

  const score = checks.notCommonWeak ? basePassed : Math.min(basePassed, 1);
  const labels: PasswordStrength["label"][] = [
    "Very Weak",
    "Weak",
    "Fair",
    "Fair",
    "Strong",
    "Very Strong",
  ];

  return {
    score,
    label: labels[score] || "Very Weak",
    checks,
    isValid,
  };
}
