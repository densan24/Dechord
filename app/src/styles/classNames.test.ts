import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Tailwind reads `foo${x}` in a source file as a single candidate and generates
 * no CSS for `foo`, so a class written against an interpolation silently does
 * nothing. That once left the phone's full-screen player with the desktop's
 * artwork size. Inside a `className={`…`}` template, put a space before `${`.
 */
function gluedInterpolations(source: string): number[] {
  const lines: number[] = [];
  for (const match of source.matchAll(/className=\{`/g)) {
    // 't' while reading template text, 'e' while reading an interpolation's code.
    const stack: ('t' | 'e')[] = ['t'];
    for (let i = match.index + match[0].length; i < source.length && stack.length; i++) {
      const c = source[i]!;
      if (stack.at(-1) === 't') {
        if (c === '`') stack.pop();
        else if (c === '$' && source[i + 1] === '{') {
          if (stack.length === 1 && !/[\s`}]/.test(source[i - 1]!)) lines.push(source.slice(0, i).split('\n').length);
          stack.push('e');
          i++;
        }
      } else if (c === '{') stack.push('e');
      else if (c === '}') stack.pop();
      else if (c === '`') stack.push('t');
    }
  }
  return lines;
}

const SRC = fileURLToPath(new URL('..', import.meta.url));

describe('className templates', () => {
  it('notices a class written against an interpolation', () => {
    expect(gluedInterpolations('<a className={`w-4${on ? " x" : ""}`} />')).toEqual([1]);
    expect(gluedInterpolations('<a className={`w-4 ${on ? `a-${b}` : ""} ${base}`} />')).toEqual([]);
  });

  it('keeps every class apart from the interpolation after it', () => {
    const glued = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx'))
      .flatMap((file) => gluedInterpolations(readFileSync(`${SRC}/${file}`, 'utf8')).map((line) => `${file}:${line}`));
    expect(glued).toEqual([]);
  });
});
