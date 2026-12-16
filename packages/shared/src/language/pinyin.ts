/**
 * Dividir o pinyin de uma palavra em sílabas, uma por caractere (VUL-46).
 * O dicionário dá o pinyin por palavra, quase sempre com espaço entre as
 * sílabas ("xǐ huan"), às vezes junto ("bùrú shuō", "hútòngr5"). O tom
 * neutro e o sandhi do 一/不 ficam como o dicionário escreve.
 */

/** As sílabas do mandarim, sem tom (ü vira u). `r` é o 儿 da erização. */
const SYLLABLES = new Set(
  `a ai an ang ao
  ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
  ca cai can cang cao ce cen ceng ci cong cou cu cuan cui cun cuo
  cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo
  da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo
  e ei en eng er
  fa fan fang fei fen feng fo fou fu
  ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
  ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
  ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
  ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo
  la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lue lun luo
  ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
  na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nue nuo
  o ou
  pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
  qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
  ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo
  sa sai san sang sao se sen seng si song sou su suan sui sun suo
  sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo
  ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
  wa wai wan wang wei wen weng wo wu
  xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
  ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
  za zai zan zang zao ze zei zen zeng zi zong zou zu zuan zui zun zuo
  zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo
  m n ng hm hng r`.split(/\s+/)
)

const LONGEST = 6

/** A letra sem tom e sem trema, em minúscula: "ǚ" → "u". */
function bare(char: string) {
  return char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * Corta um pedaço sem espaço ("bùrú", "yīhuǐr") em sílabas, a mais longa
 * primeiro, voltando atrás quando o resto não fecha. null se não dá.
 */
function syllablesOf(piece: string): string[] | null {
  const chars = Array.from(piece)
  const plain = chars.map(bare)
  if (plain.some((char) => char.length !== 1 || !/[a-z]/.test(char))) return null

  const memo = new Map<number, string[] | null>()
  const from = (at: number): string[] | null => {
    if (at === chars.length) return []
    if (memo.has(at)) return memo.get(at)!
    let found: string[] | null = null
    for (let size = Math.min(LONGEST, chars.length - at); size > 0 && !found; size--) {
      if (!SYLLABLES.has(plain.slice(at, at + size).join(''))) continue
      const rest = from(at + size)
      if (rest) found = [chars.slice(at, at + size).join(''), ...rest]
    }
    memo.set(at, found)
    return found
  }
  return from(0)
}

/**
 * A leitura de cada caractere da palavra, na ordem: 喜欢 + "xǐ huan" →
 * ["xǐ", "huan"]. null quando as sílabas não batem com os caracteres (a
 * palavra fica com a leitura inteira, sem dividir).
 */
export function splitPinyin(term: string, reading: string): string[] | null {
  const chars = Array.from(term.normalize('NFC'))
  const pieces = reading
    .normalize('NFC')
    .replace(/\d/g, '')
    .split(/[\s'’·-]+/)
    .filter(Boolean)
  if (chars.length === 0 || pieces.length === 0) return null
  if (pieces.length === chars.length) return pieces

  const syllables: string[] = []
  for (const piece of pieces) {
    const split = syllablesOf(piece)
    if (!split) return null
    syllables.push(...split)
  }
  return syllables.length === chars.length ? syllables : null
}
