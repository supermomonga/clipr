import { describe, it, expect } from 'bun:test'
import noteHandler from './note.js'

describe('content post-processing', () => {
  const normalize = (content: string) => {
    let s = content
    s = s.split('\n').map((line) => line.trimEnd()).join('\n')
    s = s.replace(/^(\s*[-*+])\s{2,}/gm, '$1 ')
    s = s.replace(/^(\s*\d+\.)\s{2,}/gm, '$1 ')
    let prev: string
    do {
      prev = s
      s = s
        .replace(/^([ \t]*[-*+] [^\n]*)\n\n(?=[ \t]*[-*+] )/gm, '$1\n')
        .replace(/^([ \t]*\d+\. [^\n]*)\n\n(?=[ \t]*\d+\. )/gm, '$1\n')
    } while (s !== prev)
    return s
  }

  it('リスト記法直後の余分な空白を1つに正規化する', () => {
    expect(normalize('-   item')).toBe('- item')
    expect(normalize('*   item')).toBe('* item')
    expect(normalize('+   item')).toBe('+ item')
    expect(normalize('1.   item')).toBe('1. item')
    expect(normalize('10.   item')).toBe('10. item')
  })

  it('インデントされたネストリストも正規化する', () => {
    expect(normalize('    -   nested')).toBe('    - nested')
    expect(normalize('  1.   nested')).toBe('  1. nested')
  })

  it('通常の行はそのまま', () => {
    expect(normalize('- item')).toBe('- item')
    expect(normalize('1. item')).toBe('1. item')
    expect(normalize('normal text')).toBe('normal text')
  })

  it('行末の trailing whitespace を除去する', () => {
    expect(normalize('line1   \nline2  \nline3')).toBe('line1\nline2\nline3')
  })

  it('行頭のインデントは保持する', () => {
    expect(normalize('  indented   ')).toBe('  indented')
  })

  it('連続するリストアイテム間の空白行を除去する', () => {
    const input = '- item1\n\n- item2\n\n- item3'
    expect(normalize(input)).toBe('- item1\n- item2\n- item3')
  })

  it('Turndown が出力する \\n    \\n（空白付き空行）も除去する', () => {
    // Turndown は loose list を "-   item\n    \n-   item" と出力する
    const input = '-   item1\n    \n-   item2\n    \n-   item3'
    expect(normalize(input)).toBe('- item1\n- item2\n- item3')
  })

  it('番号付きリストの空白行も除去する', () => {
    const input = '1. item1\n\n2. item2\n\n3. item3'
    expect(normalize(input)).toBe('1. item1\n2. item2\n3. item3')
  })

  it('リストと段落の間の空白行は保持する', () => {
    const input = 'paragraph\n\n- item1\n\n- item2'
    expect(normalize(input)).toBe('paragraph\n\n- item1\n- item2')
  })
})

describe('noteHandler.match()', () => {
  it.each([
    'https://note.com/uki_profit/n/na31ed1225e20',
    'https://note.com/uki_profit',
    'https://note.com/',
    'https://note.com/preview/n0ec46c42e0ad?prev_access_key=e2137340b9e435046ae44f07d3fa885e',
  ])('マッチする: %s', (url) => {
    expect(noteHandler.match(url)).toBe(true)
  })

  it.each([
    'http://note.com/user/n/article',
    'https://www.note.com/user',
    'https://not-note.com/',
    'https://example.com/',
  ])('マッチしない: %s', (url) => {
    expect(noteHandler.match(url)).toBe(false)
  })
})

