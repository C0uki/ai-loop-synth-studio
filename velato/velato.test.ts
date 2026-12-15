// 生成した MIDI を小さな実行器で読み、アレンジの内容と同じ出力になるか確かめる。
// 実行器は使う命令だけを VelatoPy の読み方で解釈し、移植性の条件を破ると例外を投げる。
import { describe, expect, it } from 'vitest';
import { STYLES } from '../src/data';
import type { StyleId } from '../src/types';
import { compile } from './velato';

function run(midi: Uint8Array): string {
  const notes: number[] = [];
  for (let i = 22; midi[i + 1] === 0x90; i += 8) notes.push(midi[i + 2]);
  const at = (i: number) => (((notes[i] - notes[0]) % 12) + 12) % 12;
  const vars = new Map<number, number>();
  let p = 1;
  let out = '';

  const need = (ok: boolean) => {
    if (!ok) throw new Error(`読めない音: ${p} 番目`);
  };
  const skip = (...intervals: number[]) => intervals.forEach(i => { need(at(p) === i); p++; });
  const digits = () => {
    let s = '';
    for (; at(p) !== 7; p++) s += at(p) < 7 ? at(p) - 1 : at(p) - 2;
    p++;
    return Number(s);
  };
  const value = (): number | string => {
    if (at(p) === 8) {
      skip(8, 8, 8);
      const a = value() as number;
      skip(7, 7);
      const op = at(p++);
      need(op === 2 || op === 4);
      const b = value() as number;
      skip(8, 8, 2);
      return op === 4 ? a + b : a - b;
    }
    skip(3);
    const kind = at(p++);
    if (kind === 2) {
      const v = vars.get(notes[p++]);
      need(v !== undefined);
      return v!;
    }
    if (kind === 5) return String.fromCharCode(digits());
    need(kind === 7);
    return digits();
  };
  const statement = () => {
    const head = at(p++);
    if (head === 8) {
      p++;
      skip(2);
    } else if (head === 3) {
      const v = notes[p++];
      vars.set(v, value() as number);
    } else if (head === 9) {
      skip(7);
      out += value();
    } else {
      need(head === 4);
      skip(4);
      const cond = p;
      const test = () => {
        p = cond;
        const a = value() as number;
        skip(2, 5);
        const b = value() as number;
        skip(8, 8, 2);
        return a < b;
      };
      need(test()); // VelatoPy は偽でも 1 回まわるので、最初から偽のループは禁止
      const body = p;
      let end = p;
      do {
        p = body;
        while (!(at(p) === 4 && at(p + 1) === 5)) statement();
        end = p;
      } while (test());
      // VelatoPy は終わりを「隣り合う 2 音」だけで探すので、途中に紛れがないこと
      let scan = body;
      while (!(at(scan) === 4 && (at(scan + 1) === 4 || at(scan + 1) === 5))) scan++;
      need(scan === end);
      p = end + 2;
    }
  };

  while (p < notes.length) statement();
  return out;
}

describe('Velato 版', () => {
  it.each(Object.keys(STYLES) as StyleId[])('%s の出力がアレンジと一致する', style => {
    const { midi, expected } = compile(style);
    expect(run(midi)).toBe(expected);
  });
});
