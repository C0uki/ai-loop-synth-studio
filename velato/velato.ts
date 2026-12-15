// Loop Studio のアレンジを Velato（MIDI がソースコードの難解言語）に変換する。
// C# 版と VelatoPy の両方が同じように読める命令だけを使う: Declare / Let / Print / While と + - <
//   - If は使わない（C# 版はパーサーの不具合で抜けられない）
//   - While は必ず 1 回以上まわる（VelatoPy は最初から偽でも本体を 1 回実行する）
//   - 割り算と演算の入れ子は使わない（VelatoPy は優先順位とかっこを無視し、/ は小数になる）
import { generateArrangement } from '../src/arranger';
import { PRESET_MOTIFS, STYLES } from '../src/data';
import type { BarData, NoteEvent, StyleId } from '../src/types';

// ルート音 C4 からの音程。命令も数字もこの音程で決まる
const ROOT = 60;
const [M2, m3, M3, P4, P5, m6, M6] = [2, 3, 4, 5, 7, 8, 9].map(i => ROOT + i);

const digits = (n: number) => [...String(n)].map(d => ROOT + Number(d) + (Number(d) < 6 ? 1 : 2)).concat(P5);
const lit = (n: number) => [m3, P5, ...digits(n)];
const chr = (c: string) => [m3, P4, ...digits(c.charCodeAt(0))];
const ref = (v: number) => [m3, M2, v];
const OPEN = [m6, m6, m6];
const CLOSE = [m6, m6, M2];
const add = (v: number, n: number) =>
  n === 0 ? ref(v) : [...OPEN, ...ref(v), P5, P5, n > 0 ? M3 : M2, ...lit(Math.abs(n)), ...CLOSE];
const declare = (v: number) => [m6, v, M2];
const set = (v: number, expr: number[]) => [m3, v, ...expr];
const print = (expr: number[]) => [M6, P5, ...expr];
const whileLess = (v: number, n: number, body: number[]) =>
  [M3, M3, ...ref(v), M2, P4, ...lit(n), ...CLOSE, ...body, M3, P4];

// 変数は音の高さで区別する。E（ルートの長3度）は While と読み違えられるので使わない
const VARS = Array.from({ length: 48 }, (_, i) => 48 + i).filter(p => p % 12 !== 0 && p % 12 !== 4);
const [KEY, BAR, ...SEED] = VARS;

/** 出力の部品。文字列はそのまま、NoteEvent は音の高さに置き換える。 */
type Part = string | NoteEvent;

const beat = (b: number) => String(Math.round(b * 100) / 100);
const uniq = <T>(a: T[]) => [...new Set(a)];

function barParts(bar: BarData, chord: string): Part[] {
  const parts: Part[] = [` ${bar.section} ${chord}`];
  const withBeat = (name: string, notes: NoteEvent[]) => {
    if (!notes.length) return;
    parts.push(` ${name}`);
    for (const n of notes) parts.push(' ', n, `@${beat(n.beat)}`);
  };
  withBeat('L', bar.lead);
  if (bar.chords.length) {
    parts.push(' C');
    for (const n of bar.chords.filter(n => n.beat === bar.chords[0].beat)) parts.push(' ', n);
    parts.push(`@${uniq(bar.chords.map(n => beat(n.beat))).join(',')}`);
  }
  withBeat('B', bar.bass);
  if (bar.arp.length) {
    parts.push(' A');
    for (const n of bar.arp.slice(0, 4)) parts.push(' ', n);
    parts.push(`/${beat(bar.arp[1].beat)}x${bar.arp.length}`);
  }
  for (const type of uniq(bar.drums.map(d => d.type))) {
    parts.push(` ${type}:${bar.drums.filter(d => d.type === type).map(d => beat(d.beat)).join(',')}`);
  }
  parts.push(' |');
  return parts;
}

export function compile(style: StyleId, motifId = PRESET_MOTIFS[0].id) {
  const motif = PRESET_MOTIFS.find(m => m.id === motifId);
  if (!motif) throw new Error(`motif がありません: ${motifId}`);
  const seed = motif.notes;
  const { arrangement, scale, chordNames } = generateArrangement(seed, style, STYLES[style].bpm, motif.inst);
  const { bars } = arrangement;
  const key = 48 + scale.root;
  const title = `${style} ${scale.name} ${STYLES[style].bpm}BPM |`;
  const text = (s: string) => [...s].flatMap(c => print(chr(c)));

  /** 音の高さを、定数ではなく「変数 ± 差」の計算にする */
  const pitch = (bar: BarData, n: NoteEvent): number[] => {
    const i = bar.lead.indexOf(n);
    if (i < 0) return add(KEY, n.midi - key);
    const half = (bar.barIndex % 2) * 4;
    const inBar = seed.filter(s => s.start >= half - 0.01 && s.start < half + 3.99);
    const src = inBar[bar.section === 'Chorus' ? Math.floor(i / 2) : i]; // サビは 1 音を 2 回（上と元）鳴らす
    return add(SEED[seed.indexOf(src)], n.midi - src.midi);
  };
  const barCode = (bar: BarData) => [
    ...set(BAR, add(BAR, 1)),
    ...print(ref(BAR)),
    ...barParts(bar, chordNames[bar.barIndex % 4]).flatMap(p => (typeof p === 'string' ? text(p) : print(pitch(bar, p))))
  ];

  const code = [
    ROOT,
    ...declare(KEY), ...set(KEY, lit(key)),
    ...declare(BAR), ...set(BAR, lit(0)),
    ...seed.flatMap((n, i) => [...declare(SEED[i]), ...set(SEED[i], lit(n.midi))]),
    ...text(title)
  ];
  // セクションごとに 4 小節を 1 回分とするループ
  for (let start = 0; start < bars.length; ) {
    let end = start + 4;
    while (end < bars.length && bars[end].section === bars[start].section) end += 4;
    const phrase = bars.slice(start, start + 4).flatMap(barCode);
    for (let p = start + 4; p < end; p += 4) {
      if (String(bars.slice(p, p + 4).flatMap(barCode)) !== String(phrase)) {
        throw new Error(`${style}: ${bars[start].section} の中でフレーズが違うのでループにできません`);
      }
    }
    code.push(...whileLess(BAR, end, phrase));
    start = end;
  }

  const expected = title + bars.map(bar =>
    String(bar.barIndex + 1) +
    barParts(bar, chordNames[bar.barIndex % 4]).map(p => (typeof p === 'string' ? p : String(p.midi))).join('')
  ).join('');

  return { notes: code, expected, midi: toMidi(code) };
}

/** 1 トラックの MIDI ファイル。Velato は音の順番だけを見るので長さは一定。 */
export function toMidi(notes: number[]): Uint8Array {
  const track = notes.flatMap(n => [0, 0x90, n, 100, 60, 0x80, n, 0]).concat(0, 0xff, 0x2f, 0);
  const len = track.length;
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0];
  const trk = [0x4d, 0x54, 0x72, 0x6b, len >>> 24, (len >>> 16) & 255, (len >>> 8) & 255, len & 255];
  return new Uint8Array(head.concat(trk, track));
}
