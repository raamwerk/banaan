/**
 * Master-password strength (SECURITY.md §7): at least 12 characters AND a zxcvbn score ≥ 3.
 * zxcvbn runs locally; its dictionaries are lazy-loaded so they only cost bytes on the screens
 * that set a password.
 */
export const MIN_MASTER_LENGTH = 12;
export const MIN_SCORE = 3;

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  acceptable: boolean;
  warning?: string;
}

let ready: Promise<(pw: string, inputs: string[]) => { score: 0 | 1 | 2 | 3 | 4; feedback: { warning: string | null } }> | undefined;

function load() {
  ready ??= Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-en'),
  ]).then(([core, common, en]) => {
    const factory = new core.ZxcvbnFactory({
      translations: en.translations,
      graphs: common.adjacencyGraphs,
      dictionary: { ...common.dictionary, ...en.dictionary },
    });
    return (pw: string, inputs: string[]) => factory.check(pw, inputs);
  });
  // A failed load (offline, a new deploy) is not cached, so the next keystroke tries again.
  ready.catch(() => (ready = undefined));
  return ready;
}

export async function measure(password: string, userInputs: string[] = []): Promise<Strength> {
  if (!password) return { score: 0, acceptable: false };
  const zxcvbn = await load();
  const r = zxcvbn(password, [...userInputs, 'banaan', 'banana']);
  const longEnough = [...password].length >= MIN_MASTER_LENGTH;
  return {
    score: r.score,
    acceptable: longEnough && r.score >= MIN_SCORE,
    ...(longEnough ? (r.feedback.warning ? { warning: r.feedback.warning } : {}) : { warning: `Use at least ${MIN_MASTER_LENGTH} characters.` }),
  };
}
