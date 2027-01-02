// 収集済みスナップショットの読み込みと、サイト全体で使う派生値。
//
// ■ 数値の扱い（STRATEGY.md の「絶対に守る」を実装で担保する）
//   ・ここで扱うのは **中古の流通価格**であって買取価格ではない。買取価格は公表されていない。
//   ・全レコードが source_url と fetched_at を持つ。画面には必ず両方を出す。
//   ・流通データが取れなかった車種はそもそも models に入っていない（収集側の品質ゲート）。
import fs from 'node:fs'
import path from 'node:path'

export type Model = {
  model_id: string
  maker: string
  maker_id: string
  name: string
  source_url: string
  fetched_at: string
  used_count: number
  used_price_min: number
  used_price_max: number
  new_price_min?: number
  new_price_max?: number
  new_count?: number
  category?: string
  category_rank?: number
  review_score?: number
  review_count?: number
  owner_count?: number
  displacement_cc?: number
  class_label?: string
  /** 出典サイトの中古車在庫一覧（カタログの「〇〇の中古車を見る」リンク先） */
  listing_url?: string
}

type Snapshot = {
  generated_at: string
  source: string
  source_url: string
  models: Model[]
}

const MAKER_EN: Record<string, string> = {
  ホンダ: 'honda', ヤマハ: 'yamaha', スズキ: 'suzuki', カワサキ: 'kawasaki',
  ハーレーダビッドソン: 'harley-davidson', ビーエムダブリュー: 'bmw', ドゥカティ: 'ducati',
  トライアンフ: 'triumph', ケーティーエム: 'ktm', MVアグスタ: 'mv-agusta',
  モトグッツィ: 'moto-guzzi', アプリリア: 'aprilia', ハスクバーナ: 'husqvarna',
  ピアジオ: 'piaggio', ベスパ: 'vespa', インディアン: 'indian',
  ヴィクトリー: 'victory', キムコ: 'kymco', ビューエル: 'buell',
}

function latestSnapshotPath(): string {
  const dir = path.join(process.cwd(), 'data', 'stock')
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  if (!files.length) throw new Error('data/stock にスナップショットがありません')
  return path.join(dir, files[files.length - 1])
}

let cache: Snapshot | null = null
export function snapshot(): Snapshot {
  if (!cache) cache = JSON.parse(fs.readFileSync(latestSnapshotPath(), 'utf-8'))
  return cache!
}

export function allModels(): Model[] {
  return snapshot().models
}

/**
 * 中古車在庫一覧の URL。スナップショットに listing_url があればそれを、
 * 無ければ data/listing-urls.json（出典カタログから目視で写した分）を使う。どちらも無ければ出さない。
 * ⚠️ カタログID（例 87_18）と在庫検索ID（例 1040313）は別体系で、計算では作れない。推測で組み立てないこと。
 */
let listingCache: Record<string, string> | null = null
export function listingUrl(m: Model): string | undefined {
  if (m.listing_url) return m.listing_url
  if (!listingCache) {
    const f = path.join(process.cwd(), 'data', 'listing-urls.json')
    listingCache = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')).urls ?? {} : {}
  }
  // model_id はメーカーをまたいで重複する（例 999_63＝ハーレー FLTC と BMW R18 B）ので、maker_id と組で引く
  return listingCache![`${m.maker_id}/${m.model_id}`]
}

export function makerSlug(maker: string): string {
  return MAKER_EN[maker] ?? maker.toLowerCase()
}

/** URLは /model/{メーカー英名}-{カタログID}/ 。IDのアンダースコアはハイフンにする。 */
export function modelSlug(m: Model): string {
  return `${makerSlug(m.maker)}-${m.model_id.replace('_', '-')}`
}

export function findBySlug(slug: string): Model | undefined {
  return allModels().find((m) => modelSlug(m) === slug)
}

/** 排気量クラス。バイクブロスの表記をそのままURL化すると全角が入るので対応表を持つ。 */
export const CLASSES: { slug: string; label: string; match: string }[] = [
  { slug: '50cc', label: '50cc以下（原付一種）', match: '50cc以下' },
  { slug: '125cc', label: '51〜125cc（原付二種）', match: '51～125cc' },
  { slug: '250cc', label: '126〜250cc', match: '126～250cc' },
  { slug: '400cc', label: '251〜400cc', match: '251～400cc' },
  { slug: '750cc', label: '401〜750cc', match: '401～750cc' },
  { slug: 'over750cc', label: '751〜1000cc', match: '751～1000cc' },
  { slug: 'over1000cc', label: '1001cc以上', match: '1001cc以上' },
]

export function classOf(m: Model) {
  return CLASSES.find((c) => c.label === m.class_label || c.match === m.class_label)
}

export const yen = (n: number) => `${n.toLocaleString()}円`

/** 価格帯の広さ（最大÷最小）。大きいほど状態で値が振れる＝複数社で査定を取る価値が高い。 */
export function spread(m: Model): number {
  return m.used_price_max / m.used_price_min
}

/**
 * 「強気に出られるか、早めに売るべきか」の判定。
 * 買取価格が公表されていない以上、断定はしない。**流通台数という観測事実からの示唆**として出す。
 * しきい値は同クラス内の相対位置で決める（絶対台数だと排気量クラスの規模差をそのまま拾ってしまう）。
 */
export type Stance = { key: 'scarce' | 'normal' | 'saturated'; label: string; lead: string }

export function stance(m: Model, peers: Model[]): Stance {
  const counts = peers.map((p) => p.used_count).sort((a, b) => a - b)
  const q = (r: number) => counts[Math.min(counts.length - 1, Math.floor(counts.length * r))]
  if (m.used_count <= q(0.33)) {
    return {
      key: 'scarce',
      label: '流通量が少ない車種',
      lead: '買い手から見ると代替となる車両を見つけにくいため、売却を急ぐ必要性は比較的小さいと考えられます。',
    }
  }
  if (m.used_count >= q(0.85)) {
    return {
      key: 'saturated',
      label: '流通量が多い車種',
      lead: '在庫が多い分、取引条件は買い手に有利になりやすいため、売却を決めている場合は早めに判断することも選択肢となります。',
    }
  }
  return {
    key: 'normal',
    label: '流通量が平均的な車種',
    lead: '流通台数からは売り手・買い手のどちらが有利とも判断できないため、年式・走行距離・状態などの個体差が査定結果を大きく左右します。',
  }
}

export const SITE = {
  name: 'バイク買取ナビ',
  // ⚠️ ドメインはMediaXAI側で取得中。確定したらここだけ差し替える（canonical・sitemapが追随する）。
  origin: 'https://biker-sell.com',
  description:
    '中古バイクの流通台数と価格帯を車種ごとに公開しています。買取価格は各社が公表していないため、当サイトでは断定を控え、出典を明記した実データのみを掲載しています。',
}

/**
 * 排気量の表示（2026-10-21 追加）。
 * 出典カタログの車種トップの「排気量」は1つの年式の諸元だけなので、年式で排気量が違う車種で
 * その値を全年式の値のように出さないよう、data/displacement-years.json（scripts/collect-displacement-years.py）
 * で年式ページごとに確認した値を使って年式を明記する。
 *   ・全年式を確認でき、全て同じ値           → 「669cc」（従来どおり）
 *   ・年式で値が違う（年式ページで確認できた分） → 「1584cc（2007〜2011年式。2002〜2006年式は 1449cc）」
 *   ・年式ページで確認できない年式がある／下記の除外 → 「1690cc（2017年式の値）」のように年式だけ明記
 * ・差が3%未満の値（124/124.8・248/249・1689/1690 など）は表記の丸め違いとして同じ値に扱う
 *   （例 PCX: Honda 公式は 124cm³、出典は年式により 124 と 124.8 が混在）。
 * ・ハーレーダビッドソンは年式別の値を出さず年式の明記だけにする。出典の年式ページでは 2012〜2016年式の
 *   Dyna/Softail が 1584cc（ツインカム96）だが、2012年からツインカム103（1690cc）とする資料があり
 *   （FXDF・FLS 等）、公式で確認できないため（2026-10-21）。
 * ⚠️ 年式ページで読めなかった値は推測で埋めない。
 */
type DispYears = {
  top_cc: number | null
  top_year: number | null
  variants: { id: string; year: number | null; cc: number | null }[]
}
let dispCache: Record<string, DispYears> | null = null
const YEAR_ONLY_MAKERS = new Set(['5']) // ハーレーダビッドソン（上記）
const SAME_RATIO = 0.03

/** 差が3%未満の値を1つにまとめる。戻り値は 値→まとまりの表示（「1689〜1690cc」など） */
function clusterCc(ccs: number[]): Map<number, string> {
  const u = [...new Set(ccs)].sort((a, b) => a - b)
  const out = new Map<number, string>()
  let cur: number[] = []
  const flush = () => {
    const label = cur.length === 1 ? `${cur[0]}cc` : `${cur[0]}〜${cur[cur.length - 1]}cc`
    for (const c of cur) out.set(c, label)
  }
  for (const c of u) {
    if (cur.length && (c - cur[0]) / cur[0] >= SAME_RATIO) { flush(); cur = [] }
    cur.push(c)
  }
  if (cur.length) flush()
  return out
}

/**
 * まとまりごとに、出典に載っている年式を「2008〜2011」のようにまとめる。
 * 区間は出典の年式一覧で連続しているもの（間の年が出典に無い場合もある）。
 * 同じ年式に排気量の違う仕様がある場合、その年式は両方に入る（overlap=true）。
 */
function groupByCc(vs: { year: number; key: string }[]): { groups: Map<string, string>; overlap: boolean } {
  const years = [...new Set(vs.map((v) => v.year))].sort((a, b) => a - b)
  const byKey = new Map<string, Set<number>>()
  for (const v of vs) byKey.set(v.key, (byKey.get(v.key) ?? new Set()).add(v.year))
  const overlap = years.some((y) => [...byKey.values()].filter((s) => s.has(y)).length > 1)
  const groups = new Map<string, string>()
  for (const [key, set] of byKey) {
    const parts: string[] = []
    for (let i = 0; i < years.length; i++) {
      if (!set.has(years[i])) continue
      let j = i
      while (j + 1 < years.length && set.has(years[j + 1])) j++
      parts.push(i === j ? `${years[i]}` : `${years[i]}〜${years[j]}`)
      i = j
    }
    groups.set(key, parts.join('・'))
  }
  return { groups, overlap }
}

/**
 * メーカー公式の諸元と出典の値が食い違う車種（公式ページを開いて確認したものだけ）。
 * キーは maker_id/model_id。ここにある車種は公式の値と確認元を出す。
 * ・1/999_147・999_185・999_164 Rebel 1100 / S Edition / 1100T：出典の 2025年式は 1084cc だが、
 *   Honda 公式（https://www.honda.co.jp/Rebel1100/ 主要諸元・2025年3月現在・8BL-SC87、3タイプ共通）は 1,082cm³。
 *   出典の 2021〜2024年式も 1082cc（2026-10-22 確認）
 *   2026-12-19 再確認：同ページ（主要諸元 2025年3月現在・8BL-SC87・Rebel 1100 / T / S Edition 共通）総排気量 1,082cm³＝一致
 */
const OFFICIAL_CC: Record<string, { cc: number | null; label: string }> = {
  '1/999_147': { cc: 1082, label: 'Honda 公式の主要諸元（2025年3月現在・8BL-SC87）。2026-12-19 確認' },
  '1/999_185': { cc: 1082, label: 'Honda 公式の主要諸元（2025年3月現在・8BL-SC87）。2026-12-19 確認' },
  '1/999_164': { cc: 1082, label: 'Honda 公式の主要諸元（2025年3月現在・8BL-SC87）。2026-12-19 確認' },
  // ヤマハ公式 機能・装備ページ「排気量320cm3のMT-03」「排気量320cm3のYZF-R3」（2026-10-23 確認）。
  // https://www.yamaha-motor.co.jp/mc/lineup/mt-25/feature.html ・ /mc/lineup/yzf-r25/feature.html
  // 主要諸元の表（spec.html）は諸元データ JSON が 503 で読めなかった。出典カタログは 2025年式以降 321cc
  // 2026-12-20 再確認：主要諸元の表（/mc/lineup/mt-25/spec.html・/mc/lineup/yzf-r25/spec.html が読む
  // /mc/spec-data/spec_compare_db_20261215.json）MT-03-2027・YZF-R3-2026 とも 8BL-RH25J「320cm3」・68.0mm×44.1mm＝一致
  // 2027-01-02 再確認：同じ spec.html・諸元データで MT-03-2027・YZF-R3-2026 とも 8BL-RH25J・320cm3・68.0mm×44.1mm＝一致
  '2/43_8': { cc: 320, label: 'ヤマハ公式の主要諸元（MT-03 2027年モデル・8BL-RH25J）。2027-01-02 確認' },
  '2/106_12': { cc: 320, label: 'ヤマハ公式の主要諸元（YZF-R3 2026年モデル・8BL-RH25J）。2027-01-02 確認' },
  // カワサキ公式 2027年モデルの主要諸元「総排気量 1,098cm³」（2026-10-24 確認・5車種とも同じ）。出典カタログは 1098.9cc
  // https://www.kawasaki-motors.com/ja-jp/motorcycle/z/supernaked/z1100/2027-z1100 ・ /2027-z1100-se
  // /ja-jp/motorcycle/ninja/sport/ninja-1100sx/2027-ninja-1100sx ・ /2027-ninja-1100sx-se
  // /ja-jp/motorcycle/versys/adventure-touring/versys-1100/2027-versys-1100-se
  // 2026-12-21 再確認：/2027-z1100・/2027-z1100-se の主要諸元とも 型式 8BL-ZRT10G・総排気量 1,098cm³・77.0mm x 59.0mm＝一致
  // 2027-01-02 再確認：同じ2ページで 8BL-ZRT10G・1,098cm³・77.0mm x 59.0mm＝一致
  '4/73_10': { cc: 1098, label: 'カワサキ公式の主要諸元（Z1100 2027年モデル・8BL-ZRT10G）。2027-01-02 確認' },
  '4/999_141': { cc: 1098, label: 'カワサキ公式の主要諸元（Z1100 SE 2027年モデル・8BL-ZRT10G）。2027-01-02 確認' },
  '4/999_135': { cc: 1098, label: 'カワサキ公式の主要諸元（Ninja 1100SX 2027年モデル・8BL-ZXT10H）。2026-12-22 確認' },
  '4/999_136': { cc: 1098, label: 'カワサキ公式の主要諸元（Ninja 1100SX SE 2027年モデル・8BL-ZXT10H）。2026-12-22 確認' },
  '4/999_134': { cc: 1098, label: 'カワサキ公式の主要諸元（Versys 1100 SE 2027年モデル・8BL-LZT10C）。2026-12-22 確認' },
  // スズキ公式ニュースリリース 2026/1/22「新型GSX-8T、新型GSX-8TTを日本で発売」本文「775cm3 のコンパクトなエンジン」（2026-10-25 確認）
  // https://www.suzuki.co.jp/release/b/2026/0122/pdf/0122.pdf 。製品サイト www1.suzuki.co.jp の諸元ページは 10/24・10/25 とも 503。
  // 出典カタログは 775.8cc（年式ページに 776.0cc もあり）
  // 2026-10-27: 製品サイトの主要諸元（型式 8BL-EM1AA「総排気量 775cm3」）も読めたので確認元を差し替え
  // https://www1.suzuki.co.jp/motor/lineup/gsx800ttrqbm6/?page=style
  // 2026-12-23 再確認：上の URL は 2027年モデルの /motor/lineup/gsx800ttrqbm7/?page=style へ転送。型式 8BL-EM1AA・総排気量 775cm3・84.0mm×70.0mm＝一致
  '3/999_113': { cc: 775, label: 'スズキ公式の主要諸元（8BL-EM1AA）。2026-12-23 確認' },
  // Honda 公式 製品ページの主要諸元（2026-10-26 確認）。出典カタログは小数第1位まで（PCX 2021年式以降 124.8cc・CB1000F 999.8cc）
  // https://www.honda.co.jp/PCX/ 「PCX 8BJ-JK05 総排気量 124」（2025年1月現在）
  // https://www.honda.co.jp/CB1000F/ 「CB1000F／CB1000F SE 8BL-SC94 総排気量 999」（2025年10月現在）
  // 2026-12-23 再確認：/PCX/spec/（2025年1月現在・8BJ-JK05・124）・/CB1000F/spec/（2025年10月現在・8BL-SC94・999）＝一致
  '1/192_1': { cc: 124, label: 'Honda 公式の主要諸元（2025年1月現在・8BJ-JK05）。2026-12-23 確認' },
  '1/999_187': { cc: 999, label: 'Honda 公式の主要諸元（2025年10月現在・8BL-SC94）。2026-12-23 確認' },
  // ヤマハ公式 製品ページ「価格・仕様」の主要諸元（各ページが読む諸元データ JSON。2026-10-27 確認）。出典カタログは 124.8cc / 124.7cc
  // /mc/lineup/fazzio/spec.html（spec_compare_db_20260309.json Fazzio-2026 8BJ-SEL6J「124cm3」）
  // /mc/lineup/mt-125/spec.html（spec_compare_db_20231012.json MT-125-2023 8BJ-RE45J「124cm3」）
  // /mc/lineup/xsr125/spec.html（spec_compare_db_20250319.json XSR125-2025 8BJ-RE46J「124cm3」）
  // /mc/lineup/yzf-r125/spec.html（spec_compare_db_20230921.json YZF-R125-2023 8BJ-RE45J「124cm3」）
  // 2026-12-24 再確認：4車種とも spec.html 200・諸元データ /mc/spec-data/spec_compare_db_20261215.json で型式・「124cm3」が一致
  // （内径×行程 Fazzio 52.4mm×57.9mm、MT-125／XSR125／YZF-R125 52.0mm×58.7mm）
  '2/999_121': { cc: 124, label: 'ヤマハ公式の主要諸元（Fazzio 2026年モデル・8BJ-SEL6J）。2026-12-24 確認' },
  '2/999_13': { cc: 124, label: 'ヤマハ公式の主要諸元（MT-125 2023年モデル・8BJ-RE45J）。2026-12-24 確認' },
  '2/999_107': { cc: 124, label: 'ヤマハ公式の主要諸元（XSR125 2025年モデル・8BJ-RE46J）。2026-12-24 確認' },
  '2/106_8': { cc: 124, label: 'ヤマハ公式の主要諸元（YZF-R125 2023年モデル・8BJ-RE45J）。2026-12-24 確認' },
  // ヤマハ公式 製品ページ「価格・仕様」の主要諸元（2026-10-29 確認）。出典カタログは 124.6cc / 124.7cc
  // /mc/lineup/cygnus-x/spec.html（spec_compare_db_20260422.json CYGNUS-X-2026 8BJ-SEM5J「124cm³」。出典の 2020年式以前は 124cc）
  // /mc/lineup/cygnus-gryphus/spec.html（spec_compare_db_20250410.json CYGNUS-GRYPHUS-2025 8BJ-SEJ4J「124cm3」）
  // /mc/lineup/wr125r/spec.html（spec_compare_db_20251218.json WR125R-2026 8BJ-DE14J「124cm3」。出典の 2009〜2014年式は海外仕様）
  // 2026-12-25 再確認：3車種とも spec.html 200・諸元データ /mc/spec-data/spec_compare_db_20261215.json で型式・「124cm3」・内径×行程 52.0mm×58.7mm が一致
  '2/123_2': { cc: 124, label: 'ヤマハ公式の主要諸元（シグナス X 2026年モデル・8BJ-SEM5J）。2026-12-25 確認' },
  '2/999_104': { cc: 124, label: 'ヤマハ公式の主要諸元（シグナス グリファス 2025年モデル・8BJ-SEJ4J）。2026-12-25 確認' },
  '2/80_3': { cc: 124, label: 'ヤマハ公式の主要諸元（WR125R 2026年モデル・8BJ-DE14J）。2026-12-25 確認' },
  // E-Vino は電動。出典カタログの「0.58」は排気量ではない。ヤマハ公式の主要諸元（/mc/lineup/e-vino/spec.html・
  // spec_compare_db_20220824.json E-Vino-2022 ZAD-SY11J）は排気量「-」、原動機は交流同期電動機（2026-10-29 確認）
  // 2026-12-25 再確認：諸元データ spec_compare_db_20261215.json E-Vino-2022 ZAD-SY11J・排気量「-」・交流同期電動機＝一致
  // 2026-12-26 /mc/lineup/e-vino/（製品ページ）に「発売日：2022年9月30日」「生産終了モデル」「在庫につきましては、販売店にお問合せください。」
  '2/187_1': { cc: null, label: '電動モデル。ヤマハ公式の主要諸元（E-Vino 2022年モデル・ZAD-SY11J）では排気量「-」。ヤマハ公式の製品ページの表示は「生産終了モデル」。2026-12-26 確認' },
  // ハスクバーナ公式（ja-jp）の技術仕様（2026-11-01 確認）。出典カタログは全年式 889.5cc
  // https://www.husqvarna-motorcycles.com/ja-jp/models/travel/norden-901-2026.html ・ /norden-901-expedition2026.html
  // 「排気量 889 cm³・ボア 90.7mm・ストローク 68.8mm」（並列2気筒。内径×行程からの計算も 889.05）
  // 2026-12-26 再確認：2026年モデルの同じ頁で 889 cm³・90.7mm・68.8mm＝一致
  '38/999_11': { cc: 889, label: 'ハスクバーナ公式の技術仕様（Norden 901 2026年モデル・ボア90.7mm×ストローク68.8mm）。2026-12-26 確認' },
  // SVARTPILEN 401：2024・2026年モデル、VITPILEN 401：2026年モデルは日本公式 398.6cm³（89×64mm・2026-11-28 確認）。
  // 2022年モデルは日本公式の技術仕様（Wayback 2023/1/23 保存版 /ja-jp/models/naked/svartpilen/svartpilen-401-2022.html・
  // /vitpilen/vitpilen-401-2022.html）で両車とも「排気量 373 cm³・ボア 89 mm」。出典カタログは 2018〜2022年式 373.2cc
  '38/999_2': { cc: 398.6, label: '2024年式。ハスクバーナ公式の技術仕様（2024・2026年モデル）。2022年式は公式で 373cc（2022年モデルの技術仕様）。2018〜2021年式は公式では未確認（出典カタログでは 373.2cc）。2026-11-28 確認' },
  '38/999_3': { cc: 398.6, label: 'ハスクバーナ公式の技術仕様（2026年モデル。出典カタログの 2024年式も 398.6cc）。2022年式は公式で 373cc（2022年モデルの技術仕様）。2018〜2021年式は公式では未確認（出典カタログでは 373.2cc）。2026-11-28 確認' },
  // SVARTPILEN 125：日本公式に掲載なし。国際サイト /en-int/…/svartpilen-125-2024.html（Wayback 2026/1/24 保存版）・
  // /en-int・/en-gb/…/svartpilen-125-2025.html（2026-11-28 取得）とも「Displacement 125 cm³・Bore 58 mm・Stroke 47.3 mm」。出典 2024年式 124.9cc
  '38/999_16': { cc: 125, label: '2024年式。ハスクバーナ国際サイトの技術仕様（2024・2025年モデル）・58×47.3mm。2026-11-28 確認。2021〜2022年式は公式では未確認（出典カタログでは 124.7cc）' },
  // 2026-12-02: 701 ENDURO。出典カタログも 2016年式 690・2017年式以降 692.7 だが、差3%未満で同じ値扱いになり「692.7cc」だけが出ていた。
  // 日本公式の保存版（Wayback）: /jp/enduro/dual-sport/701-enduro（2015/10/31 取得「701 Enduro 2016」Displacement 690 cm³・Bore 102 mm・Stroke 84.5 mm）、
  // /jp/enduro/dual-sport/701-enduro-1/（2017/3/18「701 ENDURO 2017」排気量 692.7 cm³・105×80mm）・/jp/enduro/701-enduro（2018/7/23「701 ENDURO 2018」同）・
  // /ja-jp/models/enduro/dual-sport/701-enduro-2020.html（2020/9/28 同）。2024・2027年モデルは 2026-11-01 に日本公式で 692.7 を確認済み。2019年モデルは未確認
  '38/13_2': { cc: 692.7, label: '2017年式以降。ハスクバーナ日本公式の技術仕様（2017・2018・2020年モデルは公式サイトの保存版、2024・2027年モデル）・105×80mm。2026-12-02 確認。2016年モデルは公式で 690cc（102×84.5mm）' },
  // ハーレーダビッドソン ジャパン公式のスペック（2026-11-02 確認・2025年モデルも同値）。出典カタログは 352.8cc / 499.5cc
  // https://www.harley-davidson.com/jp/ja/motorcycles/x-350.html 「排気量 353 cc・ボア 70.5mm・ストローク 45.2mm」（2026 HD350-10）
  // https://www.harley-davidson.com/jp/ja/motorcycles/x-500.html 「排気量 500 cc・ボア 69mm・ストローク 66.8mm」（2026 HD500-10A）
  // /jp/ja/motorcycles/2025/x-350.html ・ /2025/x-500.html も 353 cc / 500 cc
  // 2026-12-27 再確認：公式の車種ページは /jp/ja/motorcycles/2026/x-350.html ・ /2026/x-500.html に移動（旧 URL は 404 へ転送）。353 cc・70.5×45.2mm（HD350-10）、500 cc・69×66.8mm（HD500-10A）＝一致
  '5/999_121': { cc: 353, label: 'ハーレーダビッドソン公式のスペック（X350 2026年モデル・HD350-10・ボア70.5mm×ストローク45.2mm）。2026-12-27 確認' },
  '5/999_122': { cc: 500, label: 'ハーレーダビッドソン公式のスペック（X500 2026年モデル・HD500-10A・ボア69mm×ストローク66.8mm）。2026-12-27 確認' },
  // FXST ソフテイルスタンダード：ハーレーダビッドソン ジャパン公式の旧年式ページ（Wayback 保存版・2026-11-24 確認）
  // /jp/ja/motorcycles/2022/softail-standard.html（2023/9/30 取得）・/2023/softail-standard.html・/2024/softail-standard.html
  // いずれも「ボア 100 mm・ストローク 111.1 mm・排気量 1,745 cc」。出典カタログは 2020年式 1746cc（2020年モデルの公式ページ保存版は諸元が読めず未確認）
  '5/1_1': { cc: 1745, label: 'ハーレーダビッドソン ジャパン公式のスペック（2022〜2024年モデル・100×111.1mm）。2026-11-24 確認。出典カタログでは 2020年式 1746cc（公式では未確認）' },
  // トライアンフ ジャパン公式（triumphmotorcycles.jp）の主要諸元「排気量」（2026-11-03 確認）。出典カタログは内径×行程からの計算値（小数・端数）
  // /bikes/adventure/tiger-900/specification 「TIGER 900 GT / GT PRO / RALLY PRO MY24 排気量 888 cc・ボア 78.0・ストローク 61.9」（出典 887.3）
  '10/999_26': { cc: 888, label: 'トライアンフ公式の主要諸元（2024年モデル）。2026-11-03 確認' },
  '10/999_27': { cc: 888, label: 'トライアンフ公式の主要諸元（2024年モデル）。2026-11-03 確認' },
  // /bikes/adventure/tiger-1200/specification 「TIGER 1200 GT PRO / RALLY PRO MY24 1160 cc・90.0×60.7」（出典 1158.4。Rally Explorer 999_48 は出典も 1160 で一致）
  '10/999_45': { cc: 1160, label: 'トライアンフ公式の主要諸元（2024年モデル）。2026-11-03 確認' },
  '10/999_47': { cc: 1160, label: 'トライアンフ公式の主要諸元（2024年モデル）。2026-11-03 確認' },
  // /bikes/adventure/tiger-sport-660/specification 「TIGER SPORT 660 2025 / 2022 660 cc・74.0×51.1」（出典 659.3）
  '10/999_38': { cc: 660, label: 'トライアンフ公式の主要諸元（2022・2025年モデル）。2026-11-03 確認' },
  // /bikes/roadsters/trident/specification ・ /bikes/previous-model-year/models/trident-660-2025 「TRIDENT 660 2025 660 cc」（出典 659.3・2026年式）
  '10/999_32': { cc: 660, label: 'トライアンフ公式の主要諸元（2025年モデル）。2026-11-03 確認' },
  // /bikes/sport/daytona-660/specification 「DAYTONA 660 2025 660 cc・74.04×51.1」（出典 659.3）
  '10/999_56': { cc: 660, label: 'トライアンフ公式の主要諸元（2025年モデル）。2026-11-03 確認' },
  // /bikes/adventure/tiger-sport-800/specification 「TIGER SPORT 800 798 cc・78.0×55.7」（出典 798.4）
  '10/999_64': { cc: 798, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  // /bikes/classic/bonneville-scrambler-1200/specification 「SCRAMBLER 1200 X / XE (MY24) 1200 cc・97.6×80」（出典 1197）
  '10/999_54': { cc: 1200, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  '10/999_6': { cc: 1200, label: 'トライアンフ公式の主要諸元（2024年モデル）。2026-11-03 確認' },
  // /bikes/classic/bonneville-speed-twin-1200/specification 「SPEED TWIN 1200 / 1200 RS 1200 cc・97.6×80」（出典 1197）
  '10/999_7': { cc: 1200, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  '10/999_61': { cc: 1200, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  // /bikes/classic/bonneville-speed-twin-900/specification ・ /bonneville-scrambler-900/specification 「900 cc・84.6×80」（出典 899）
  '10/999_49': { cc: 900, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  '10/999_50': { cc: 900, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  // 2026-11-25: /bikes/classic/bonneville/bonneville-t100 のスペック「排気量 900 cc・ボア 84.6 mm・ストローク 80 mm」（現行モデル）。
  // 出典カタログは 2017〜2026年式 899・2005〜2014年式 865・2002〜2004年式 790。旧年式の公式諸元は未確認のため出典値として併記
  // 2026-11-26: 生産終了・改名済みの車種をトライアンフ ジャパン公式のスペックページの保存版（Wayback）で照合（現行サイトの specification は今日 curl に 403）
  // web.archive.org/web/20220813054203/https://www.triumphmotorcycles.jp/bikes/adventure/tiger-850-sport/specification「TIGER 850 SPORT 排気量 888 cc・ボア 78.0 mm・ストローク 61.9 mm」（出典 887.3・2021〜2024年式）
  '10/999_33': { cc: 888, label: 'トライアンフ公式の主要諸元（2022年8月の公式ページ保存版・78.0×61.9mm）。2026-11-26 確認。出典カタログでは 2021〜2024年式 887.3cc' },
  // web.archive.org/web/20220925140743/https://www.triumphmotorcycles.jp/bikes/classic/bonneville-speed-twin-900/specification（title「2021 Street Twinスペック」）「排気量 900 cc・ボア 84.6 mm・ストローク 80 mm」（出典 899・2016〜2021年式）
  '10/31_5': { cc: 900, label: 'トライアンフ公式の主要諸元（2021年モデル Street Twin のスペックページ・2022年9月の保存版・84.6×80mm）。2026-11-26 確認。出典カタログでは 2016〜2021年式 899cc（2016〜2020年式は公式では未確認）' },
  // web.archive.org/web/20220925142343/https://www.triumphmotorcycles.jp/bikes/classic/bonneville-scrambler-900/specification（title「2021 STREET SCRAMBLER」）「排気量 900 cc・ボア 84.6 mm・ストローク 80 mm」（出典 899・2017〜2021年式）
  '10/37_1': { cc: 900, label: 'トライアンフ公式の主要諸元（2021年モデル Street Scrambler のスペックページ・2022年9月の保存版・84.6×80mm）。2026-11-26 確認。出典カタログでは 2017〜2021年式 899cc（2017〜2020年式は公式では未確認）' },
  // web.archive.org/web/20081222060040/http://www.triumph.co.uk:80/uk/Speedmaster_Specifications.aspx（2011/8/10 保存版も同じ）「2008 Motorcycles Speedmaster Engine Type Air-cooled, DOHC, parallel-twin Capacity 865cc Bore/Stroke 90.0 x 68.0mm」（出典 865・2005〜2015年式）
  '10/21_1': { cc: 865, label: 'トライアンフ英国公式サイトの2008年モデル Speedmaster 諸元（2008年12月・2011年8月の保存版）・空冷 DOHC 並列2気筒・90.0×68.0mm。2026-11-26 確認。出典カタログでは 2005〜2015年式 865cc、2003〜2004年式 790cc（790cc は公式では未確認）' },
  // web.archive.org/web/20190924000050/https://www.triumphmotorcycles.jp/bikes/classic/bonneville-speedmaster/specification「Bonneville Speedmaster スペック タイプ 水冷SOHC並列2気筒 8バルブ270°クランク 排気量 1200 cc ボア 97.6 mm ストローク 80 mm」（出典 1200）
  '10/999_1': { cc: 1200, label: 'トライアンフ ジャパン公式の Bonneville Speedmaster スペック（2019年9月の公式ページ保存版）・水冷 SOHC 並列2気筒・97.6×80mm。2026-11-26 確認' },
  // Sprint SPORT900（Sprint Sports）：トライアンフ英国公式 1998年の車種ページの諸元（Wayback 保存版・2026-11-30 確認）
  // web.archive.org/web/19980703134112/http://www.triumph.co.uk:80/models/sps_spec.htm「Sprint Sports Specification Engine Type Liquid-cooled, DOHC,
  // in-line 3 cylinder Capacity 885cc Bore/Stroke 76 x 65mm Compression Ratio 10.6 : 1 Fuel System 3 x 36mm flat side CV」（1998/4/15 保存版も同じ）。
  // 出典カタログは排気量 865 だが、同じページの内径×行程 76×65mm・圧縮比 10.6・キャブレターは公式と一致し、計算値も 884.6cc
  '10/22_2': { cc: 885, label: 'トライアンフ英国公式サイトの Sprint Sports 諸元（1998年の公式ページ保存版）・水冷 DOHC 並列3気筒・76×65mm。2026-11-30 確認。出典カタログでは 865cc' },
  '10/31_3': { cc: 900, label: '現行モデル。トライアンフ公式の主要諸元（84.6×80mm）。2026-11-25 確認。出典カタログでは 2017〜2026年式 899cc、2005〜2014年式 865cc、2002〜2004年式 790cc（旧年式は公式では未確認）' },
  // /bikes/classic/speed-400/specification ・ /scrambler-400-x/specification 「398.15 cc・89.0×64.0」（出典 398）
  '10/999_52': { cc: 398.15, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  '10/999_53': { cc: 398.15, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  // /bikes/rocket-3/rocket-3-storm/specification 「ROCKET 3 STORM R / STORM GT 2458 cc・110.2×85.9」（出典 2457。Rocket 3 R/GT MY23 は出典も 2458 で一致）
  '10/999_57': { cc: 2458, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  '10/999_58': { cc: 2458, label: 'トライアンフ公式の主要諸元。2026-11-03 確認' },
  // ドゥカティ ジャパン公式 https://www.ducati.com/jp/ja/bikes/ のテクニカルスペック（2026-11-05 確認）。出典カタログは小数まで（659.4・890.2）
  // /motard/hypermotard-698-mono 「Hypermotard 698 Mono / RVE 排気量 659cc・116×62.4」（出典 659.4）
  '8/999_92': { cc: 659, label: 'ドゥカティ公式の主要諸元。2026-11-05 確認' },
  // /panigale/panigale-v2 ・ /streetfighter/streetfighter-v2 「V2 / V2 S 排気量 890cc・96×61.5」（出典 2025年式 890.2。旧型は出典 955）
  '8/999_51': { cc: 890, label: '2025年式。ドゥカティ公式の主要諸元。2026-11-05 確認。2020〜2024年式は 955cc' },
  '8/999_94': { cc: 890, label: 'ドゥカティ公式の主要諸元。2026-11-05 確認' },
  '8/999_85': { cc: 890, label: '2025年式。ドゥカティ公式の主要諸元。2026-11-05 確認。2022〜2024年式は 955cc' },
  '8/999_95': { cc: 890, label: 'ドゥカティ公式の主要諸元。2026-11-05 確認' },
  // 公式アーカイブ /jp/ja/bike-archive/monster-821/model-year-2015〜2017 「排気量 821cc・88×67.5」（現在は302で開けないため Wayback の保存版 2022年7月取得分。出典 821.1）
  '8/2_34': { cc: 821, label: 'ドゥカティ公式の主要諸元（2015〜2017年モデルの公式アーカイブ保存版）。2026-11-05 確認' },
  // KTM 公式 ktm.com の Technical Details（2026-11-06 確認・2026-12-28 再確認で値は同じ）。どちらも ja-jp に掲載がないため国際サイト等の値
  // /en-int/models/adventure/2025-ktm-250-adventure.html 「Displacement 249.07 cm³」（出典は 2025・2021年式とも 248.8。2021年式の公式ページは無い）
  '33/999_24': { cc: 249.07, label: '2025年式。KTM 国際サイトの主要諸元。2026-12-28 確認。2021年式は出典カタログで 248.8cc' },
  // /en-int・/en-au/models/supersport/2024-ktm-rc-390.html、/en-ph/…/2022-ktm-rc-390.html 「Displacement 373 cm³」（出典 373.2。en-in の FAQ のみ 373.27 cc）
  '33/32_2': { cc: 373, label: '2022・2024年式。KTM 公式の海外サイトの主要諸元。2026-12-28 確認' },
  // 2026-11-23: 旧輸入元サイト KTM ジャパン（ktm-japan.co.jp/lineup/model/<車種>）の保存版（Wayback）の主要諸元。
  // 出典カタログは年式間の差が3%未満で同じ値扱いになり、新しい年式の値だけが出ていた
  // /250duke（2016/3/15・2017/1/30 取得）「総排気量 248.8cc・72✕61.1㎜」。出典は 2015〜2022年式 248.8・2024/2026年式 249.0（11/6 の公式照合では 2027年式 249.07＝2024/2026年式は公式未確認）
  // 1190 RC8：KTM ジャパン公式 製品ページの主要諸元（Wayback 保存版・2026-11-30 確認）
  // www.ktm-japan.co.jp/2008/models/rc8/rc8.html（2008/4/16）・/2008/models/superbike/rc8.html（2008/4/10）「総排気量 1148cc 内径×行程 103×69mm」
  // /2009/models/superbike/1190rc8.html（2009/4/1）「総排気量 1149cc 内径×行程 103×69mm」。出典カタログは 2008〜2010年式とも 1148cc
  '33/2_1': { cc: 1148, label: '2008年式。KTM ジャパン公式の主要諸元（2008年モデルの製品ページ保存版）・103×69mm。2009年モデルは公式で 1149cc（同じ 103×69mm）。2010年式は公式では未確認（出典カタログでは 2008〜2010年式 1148cc）。2026-11-30 確認' },
  '33/25_10': { cc: 248.8, label: 'KTM ジャパン公式の主要諸元（2016・2017年の製品ページ保存版）・72×61.1mm。2026-11-23 確認。出典カタログでは 2024・2026年式 249cc（公式では未確認）' },
  // /125duke（2015/11/27・2016/12/19 取得）「総排気量 124.7cc・58×47.2㎜」。出典は 2011〜2022年式 124.7・2024/2026年式 124.9（2024年式は 11/6 に KTM 公式で 124.9 を確認）
  '33/25_5': { cc: 124.9, label: '2024年式。KTM 公式サイトの主要諸元。2026-11-06 確認。2011〜2022年式（出典カタログ）は KTM ジャパン公式（2015・2016年の製品ページ保存版）で 124.7cc・58×47.2mm' },
  // インディアン日本公式 indianmotorcycle.co.jp/2024/indian-challenger-limited/ ・ /2024/indian-challenger-dark-horse/ 「排気量 1767 cc・108mm x 96.5mm」（2026-11-07 確認）
  // Wayback 保存版 2022/1/22 の公式 /indian-challenger-dark-horse/ も 1767 cc。出典カタログは 2020〜2021年式 1768（内径×行程は公式と同じ 108×96.5）。現行の with 112 Package は 1834cc で別エンジン
  // 2026-12-29 再確認: 日本公式は www.indianmotorcycle.co.jp がトップも含め 404 → Wayback 保存版 2026/8/14（両車種）で「排気量 1767 cc・108mm x 96.5mm」。同じページの概要欄は「1768 CC」と表示している
  '100/999_12': { cc: 1767, label: '2024年モデル。インディアン日本公式の主要諸元（製品ページの2026年8月の保存版）・108×96.5mm。2026-12-29 確認。2020〜2021年式は出典カタログで 1768cc' },
  '100/999_13': { cc: 1767, label: '2024年モデル。インディアン日本公式の主要諸元（製品ページの2026年8月の保存版）・108×96.5mm。2026-12-29 確認。2020〜2021年式は出典カタログで 1768cc' },
  // MV アグスタ公式の技術仕様書 mvagusta.it/Tools/download.aspx?file=/upload/ProductsDownload/file/f_116.pdf「F4 1078 RR 312 - RR 1+1 312（Rev. No. 2 - 05/10/07）Total displacement 1078.37 cm3・Bore x stroke 79 mm x 55 mm」
  // 現在の mvagusta.com に F4 のページがないため Wayback の保存版（2026-11-08 確認・2026-12-29 再確認で値は同じ）。伊語版 f_119.pdf（F4 BRUTALE 1078 RR）も「Cilindrata totale 1078,37 cm3」。出典カタログは 2008年式 1078.8
  '14/3_13': { cc: 1078.37, label: '2008年モデル。MV アグスタ公式の技術仕様書（公式サイトの保存版）・79×55mm。2026-12-29 確認' },
  // 輸入元ピアッジオ グループ ジャパンのニュースリリース（主要諸元）。aprilia.com / vespa.com の jp_JA は 403 のため（2026-11-10 確認・2026-12-30 に下の9本の PDF を再確認して全て同じ値）
  // https://www.piaggio.co.jp/2024PR/PGJPR24-043.pdf 「RS 457 総排気量 457 cc・69 mm × 61.1 mm」（2024/11/20）、/2026PR/PGJPR26-009.pdf も 457 cc。出典カタログは 2024・2026年式 456.9
  '11/999_34': { cc: 457, label: '2024・2026年モデル。輸入元ピアッジオ グループ ジャパンのニュースリリースの主要諸元・69×61.1mm。2026-12-30 確認' },
  // /2024PR/PGJPR24-016.pdf（2024/5/22 新型プリマベーラ／スプリント）・/2025PR/PGJPR25-015.pdf「125：124 cc（52×58.6）、150：155 cc（58×58.6）」
  // 旧年式: /2016PR/PGJ16-015.pdf プリマベーラ 125 ABS 124.4cc・スプリント 150 154.8cc、/2017PR/PGJ17-010.pdf プリマベーラ 150 154.8cc、
  // /2018PR/PGJ18-006.pdf・/2019PR/PGJ19-012.pdf・/2020PR/PGJPR20-012.pdf スプリント 150 154.8cc
  // 出典カタログはプリマベーラ 125 124.5（2016年式 124.4）、プリマベーラ 150・スプリント 150 154.8
  '17/23_1': { cc: 124, label: '2024・2025年モデル。輸入元ピアッジオ グループ ジャパンのニュースリリースの主要諸元・52×58.6mm。2026-12-30 確認。2016年モデルは同社リリースで 124.4cc' },
  '17/23_3': { cc: 155, label: '2024・2025年モデル。輸入元ピアッジオ グループ ジャパンのニュースリリースの主要諸元・58×58.6mm。2026-12-30 確認。2017年モデルは同社リリースで 154.8cc' },
  // インディアン日本公式の保存版（Wayback・2026-11-10 確認）: /lineup/2017/springfield（2018/9/9 取得）・/lineup/2018/2018-09springfield・/lineup/2019-09springfield（2019/8/26 取得）
  // とも「Thunder Stroke 111 排気量 1811 cc・101×113」。/indian-springfield/（2020/10/6 取得・2021 ラインアップ）は「Thunderstroke 116 排気量 1890 cc・103.2×113」。
  // 出典カタログは 2016〜2021年式すべて 1811（2021年式は公式と食い違い）。
  // 2026-11-16 追加確認: /springfield/（2019/12/10 取得・ナビ「2020ラインアップ」）も「Thunder Stroke 111 排気量 1811 cc・101×113」。2016年モデルの日本公式ページは保存版なし
  // 2026-11-27 追加確認: 米国公式 indianmotorcycle.com/en-us/2016/bagger/springfield-indian-red-2016-indian/（2020/9/25 取得・title「2016 Indian Springfield」）
  // 「Thunderstroke 111・Bore x Stroke 101 mm x 113 mm・Displacement 111 cu in (1,811 cc)」＝2016年モデルも 1811
  '100/282_1': { cc: 1811, label: '2016〜2020年モデル。インディアン公式の主要諸元（公式サイトの保存版）。2026-11-27 確認。2021年モデルは公式で 1890cc' },
  // Chief Vintage（出典 2013〜2017・2019・2020年式すべて 1811）。米国・英国公式の保存版（Wayback・2026-11-27 確認）:
  // 2013年モデル /en-us/2013/chief/chief-vintage/pages/specifications.aspx（2013/7/22 取得）「Engine Type Power Plus, Air-Cooled・Displacement 105 Cubic Inches・3.966" x 4.25"」（cc 表記なし）
  // 2014年モデル /en-uk/chief-vintage-motorcycle/specs（2013/8/28 取得）「Thunder Stroke 111・Displacement 1811 cc (111 cu in)・101mm x 113mm」
  // 2015年モデル /en-us/2015/chief-vintage-indian-red（2016/3/30 取得）「111 cu in / 1811 cc」、2016年モデル /en-us/2016/bagger/chief-vintage-indian-red-2016-indian/（2020/8/15 取得）「Thunderstroke 111・111 cu in・101 mm x 113 mm」
  // 2017・2019・2020年モデルは 11/10・11/16 に日本公式の保存版で 1811 を確認済み
  '100/96_3': { cc: 1811, label: '2014〜2020年モデル。インディアン公式の主要諸元（公式サイトの保存版）。2026-11-27 確認。2013年モデルは公式で別エンジン（Power Plus 105 cu in）' },
  '17/24_1': { cc: 155, label: '2024・2025年モデル。輸入元ピアッジオ グループ ジャパンのニュースリリースの主要諸元・58×58.6mm。2026-12-30 確認。2016〜2020年の同社リリースでは 154.8cc' },
  // BMW Motorrad 日本公式 bmw-motorrad.jp/ja/models/<区分>/<車種>/technicaldata.html「データ＆装備」の「排気量」（2026-11-11 確認）。
  // 公式サイトは 11/3〜11/11 とも応答なし（タイムアウト）のため Wayback の保存版（2026年4〜8月取得）。ページに年式の表記はない＝現行モデルの値
  // R 1300 GS（20260817）・GS Adventure（20260519）・R（20260717）・RS（20260717）・RT（20260711）「106.5 mm x 73 mm 排気量 1,300 cc」（出典 1300.5。出典の年式は 2024・2025 のみ）
  '7/999_73': { cc: 1300, label: 'BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認' },
  '7/999_75': { cc: 1300, label: 'BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認' },
  '7/999_79': { cc: 1300, label: 'BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認' },
  '7/999_80': { cc: 1300, label: 'BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認' },
  '7/999_81': { cc: 1300, label: 'BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認' },
  // F 900 GS（20260717）・F 800 GS（20260519）・F 900 R（20260610）「86 mm x 77 mm 排気量 894 cc」（出典 895。F 900 XR 999_59 は出典の 2025年式も 894 で一致）
  '7/999_71': { cc: 894, label: 'BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認' },
  '7/4_8': { cc: 894, label: '2024年式（現行型）。BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認。2008〜2018年式は出典カタログで 798cc' },
  '7/999_58': { cc: 894, label: '現行モデル。BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認。2020〜2024年式は出典カタログで 895cc（公式未確認）' },
  // C 400 GT（20260516）「80 mm x 69.6 mm 排気量 349 cc」（出典 349.8）
  '7/999_38': { cc: 349, label: '現行モデル。BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認。2019〜2024年式は公式未確認' },
  // K 1600 GT（20260519）・GTL（20260411）「72 mm x 67.5 mm 排気量 1,648 cc」（出典 2024・2025年式 1648.9、2011〜2023年式 1649）
  '7/3_17': { cc: 1648, label: '現行モデル。BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認。2011〜2023年式は出典カタログで 1649cc（公式未確認）' },
  '7/3_16': { cc: 1648, label: '現行モデル。BMW Motorrad 日本公式の諸元（公式サイトの保存版）。2026-11-11 確認。2011〜2023年式は出典カタログで 1649cc（公式未確認）' },
  // 2026-11-12: 公式サイトが応答（Wayback は Temporarily Offline）。同じ「データ＆装備」ページを直接確認。ページに年式の表記はない
  // R 18／Classic／B／Roctane「107.1 mm x 100 mm 排気量 1,801 cc」（出典は全年式 1802）
  '7/999_60': { cc: 1801, label: '現行モデル。BMW Motorrad 日本公式の諸元。2026-11-12 確認。出典カタログ（2020〜2025年式）は 1802cc' },
  '7/999_62': { cc: 1801, label: '現行モデル。BMW Motorrad 日本公式の諸元。2026-11-12 確認。出典カタログ（2021〜2025年式）は 1802cc' },
  '7/999_63': { cc: 1801, label: '現行モデル。BMW Motorrad 日本公式の諸元。2026-11-12 確認。出典カタログ（2022〜2025年式）は 1802cc' },
  '7/999_68': { cc: 1801, label: '現行モデル。BMW Motorrad 日本公式の諸元。2026-11-12 確認。出典カタログ（2023〜2025年式）は 1802cc' },
  // G 310 R（roadster/g310r）・G 310 GS（adventure/g310gs）「80 mm x 62.1 mm 排気量 312 cc」（出典は全年式 313。トップページの車種一覧には無いがページは公開中）
  '7/5_8': { cc: 312, label: 'BMW Motorrad 日本公式の諸元（年式の表記なし）。2026-11-12 確認。出典カタログ（2017〜2024年式）は 313cc' },
  '7/5_9': { cc: 312, label: 'BMW Motorrad 日本公式の諸元（年式の表記なし）。2026-11-12 確認。出典カタログ（2017〜2024年式）は 313cc' },
  // 2026-11-14: 公式サイトは応答なし → Wayback の保存版 /ja/models/urban_mobility/c400x/technicaldata.html（20190821・20230929 取得）
  // とも「80 mm x 69.6 mm 排気量 349 cc」（出典は全年式 349.8）。C 400 GT（999_38）と同じボア×ストローク
  '7/999_30': { cc: 349, label: 'BMW Motorrad 日本公式の諸元（公式サイトの2019年8月・2023年9月の保存版）。2026-11-14 確認。出典カタログ（2018〜2025年式）は 349.8cc' },
  // 2026-11-15: 公式サイトは応答なし → Wayback の日本公式の保存版で照合
  // K 1300 S：/jp/ja/bike/sportbikes/k1300s/k1300s_compare.html（20120605 取得・K 1300 S のモデル比較）「80mm x 64.3mm 排気量 1,292cc」
  //   同じエンジンの K 1300 R データページ（20141122 取得）も「80mm x 64.3mm 排気量 1,292cc」。出典は全年式 1292.7
  '7/3_13': { cc: 1292, label: 'BMW Motorrad 日本公式の諸元（公式サイトの2012年6月の保存版）。2026-11-15 確認。出典カタログ（2009〜2015年式）は 1292.7cc' },
  // K 1200 R：/Product/Roadsters/k1200r/k1200r_datasheet.html（20060215 取得）「総排気量 1156cc 79mm×59mm」
  // K 1200 S：/Product/Sport/K1200S/k1200s_datasheet.html（20050316 取得）「総排気量 1156cc 79×59mm」。出典は全年式 1157
  '7/3_10': { cc: 1156, label: 'BMW Motorrad 日本公式の諸元（公式サイトの2006年2月の保存版）。2026-11-15 確認。出典カタログ（2005〜2008年式）は 1157cc' },
  '7/3_9': { cc: 1156, label: 'BMW Motorrad 日本公式の諸元（公式サイトの2005年3月の保存版）。2026-11-15 確認。出典カタログ（2004〜2008年式）は 1157cc' },
  // 2026-11-17: Honda 公式ニュースリリースの主要諸元。出典カタログも 2004〜2007年式 998・2008〜2019年式 999 だが、
  // 差3%未満で同じ値扱いになり「999cc」だけが出ていた
  // https://global.honda/jp/news/2004/2040331-cbr1000rr.html ・ /2006/2061113-cbr1000rr.html「SC57E 総排気量 998・75.0×56.5」
  // https://global.honda/jp/news/2008/2080620-cbr1000rr.html ・ /2014/2140121-cbr1000rr.html「SC59E 999・76.0×55.1」、
  // /2018/2180315-cbr1000rr.html「SC77E 999・76.0×55.1」
  '1/5_10': { cc: 999, label: '2008〜2019年式（SC59・SC77）。Honda 公式ニュースリリースの主要諸元。2026-11-17 確認。2004〜2007年式（SC57）は同リリースで 998cc' },
  // 2026-12-05: ゴールドウイング（31_8）。出典カタログも 2001〜2016年式 1832・2018年式以降 1833 だが、
  // 差3%未満で同じ値扱いになり「1833cc（2001〜2026年式）」と出ていた（CBR1000RR と同じ型）
  // 現行 https://www.honda.co.jp/GOLDWING/ 主要諸元「ホンダ・8BL-SC79 総排気量 1,833」（2026年2月現在）・
  // https://global.honda/jp/news/2018/2181012-goldwing.html「2BL-SC79・SC79E 1,833・73.0×73.0」
  // https://global.honda/jp/news/2001/2010822-goldwing.html「BC-SC47・SC47E 1,832・74.0×71.0」・
  // /2006/2060213-gl1800.html・https://www.honda.co.jp/news/2009/2090610-goldwing.html「EBL-SC47 1,832」
  // GL1500：https://www.honda.co.jp/factbook/motor/GOLDWING/201411/GOLDWING_201411.pdf（2014年11月 プレスインフォメーション）「1,520cc 6 気筒エンジン」
  '1/31_8': { cc: 1833, label: '2018〜2026年式（SC79）。Honda 公式の主要諸元（現行製品ページ・2018年ニュースリリース）。2001〜2016年式（GL1800・SC47）は Honda 公式ニュースリリース（2001・2006・2009年）で 1832cc、1988〜2000年式（GL1500）は Honda 公式資料で 1520cc。2026-12-05 確認' },
  // 2026-12-06 フォルツァ Z（1/156_3・出典 2004〜2012年式）・フォルツァ X（1/156_2・出典 2004〜2009年式）も同じ型。
  // 出典も 2004〜2007年式 249・2007年12月以降 248 だが、差3%未満で同じ値扱いになり「248cc」だけが出ていた
  // https://global.honda/jp/news/2004/2040330-forza.html ・ /2006/2060322-forza.html「BA-MF08 総排気量 249・72.7×60.0」（X・Z 共通）
  // https://global.honda/jp/news/2007/2071204-forza.html（Z・12/25発売）・/2008/2080304-forza.html（X 追加・3/14発売）・
  // /2010/2100121-forza.html「JBK-MF10 248・68.0×68.5」
  '1/156_3': { cc: 248, label: '2007年12月発売以降のフォルツァ Z（JBK-MF10）。Honda 公式ニュースリリース（2007・2010年）の主要諸元。2004〜2007年式（BA-MF08）は Honda 公式ニュースリリース（2004・2006年）で 249cc。2026-12-06 確認' },
  '1/156_2': { cc: 248, label: '2008〜2009年式（JBK-MF10）。Honda 公式ニュースリリース（2008年3月）の主要諸元。2004〜2006年式（BA-MF08）は Honda 公式ニュースリリース（2004・2006年）で 249cc。2026-12-06 確認' },
  // 2026-12-15 フォルツァ（1/156_1・出典 2000〜2003年式 249／2018年式 248／2021年式以降 249）も同じ型。
  // 差3%未満で同じ値扱いになり「249cc」だけが出ていた → 型式別に（Honda 公式ニュースリリース・主要諸元を WebFetch）
  // https://global.honda/jp/news/2018/2180511-forza.html「2BK-MF13・MF13E 248・68.0×68.5」（7/20発売）
  // https://global.honda/jp/news/2021/2210309-forza.html「2BK-MF15・MF15E 249・67.0×70.7」（3/25発売）
  // https://global.honda/jp/news/2024/2241219-forza.html「8BK-MF17・MF17E 249・67.0×70.7」（2025/1/16発売）・/FORZA/spec/ 2024年12月現在 249
  '1/156_1': { cc: 249, label: '2021年3月発売以降のフォルツァ（2BK-MF15・8BK-MF17）。Honda 公式ニュースリリース（2021・2024年）と現行の主要諸元・67.0×70.7mm。2018年7月発売のモデル（2BK-MF13）は Honda 公式ニュースリリース（2018年）で 248cc・68.0×68.5mm。2026-12-15 確認' },
  // 2026-12-07: グロムは出典も 2013〜2020年式 124・2021年式以降 123 だが差3%未満で「123cc」だけが出ていた → 型式別に
  // https://global.honda/jp/news/2021/2210309-grom.html「2BJ-JC92 JC92E 123・50.0×63.1」
  // https://global.honda/jp/news/2020/2200227-grom.html「2BJ-JC75 JC75E 124・52.4×57.9」
  // https://global.honda/jp/news/2014/2140414-grom.html「EBJ-JC61 JC61E 124・52.4×57.9」（本文「2013年6月に発売して以来」）
  '1/199_1': { cc: 123, label: '2021年式以降（2BJ-JC92）。Honda 公式ニュースリリース（2021年）の主要諸元。2014〜2020年式（EBJ-JC61・2BJ-JC75）は Honda 公式ニュースリリース（2014・2020年）で 124cc（2013年発売時の諸元は公式では未確認）。2026-12-07 確認' },
  // 2026-12-08: PCX150（1/192_2）も同じ型。出典も 2012〜2017年式 152・2018年式以降 149 だが差3%未満で「149cc」だけが出ていた
  // https://global.honda/jp/news/2012/2120420-pcx150.html「JBK-KF12 KF12E 152・58.0×57.9」（6/7発売）
  // https://global.honda/jp/news/2014/2140411-pcx.html「JBK-KF18 KF18E 152・58.0×57.9」（5/16発売）
  // https://global.honda/jp/news/2018/2180315-pcx.html「2BK-KF30 KF30E 149・57.3×57.9」（4/20発売）
  '1/192_2': { cc: 149, label: '2018年4月発売以降の PCX150（2BK-KF30）。Honda 公式ニュースリリース（2018年）の主要諸元。2012〜2017年式（JBK-KF12・JBK-KF18）は Honda 公式ニュースリリース（2012・2014年）で 152cc。2026-12-08 確認' },
  // 2026-12-08: Dio110（1/130_9）は出典 2011〜2013年式 107・2015〜2019年式 108・2021年式以降 109 だが差3%未満で「109cc（2026年式の値）」だった
  // https://global.honda/jp/news/2011/2110628-dio110.html「EBJ-JF31 JF31E 107・50.0×55.0」（7/18発売）
  // https://global.honda/jp/news/2015/2150227-dio110.html「EBJ-JF58 JF58E 108・50.0×55.1」（3/6発売）・/2019/2190131-dio110.html「2BJ-JF58 108」
  // https://global.honda/jp/news/2021/2210129-dio110.html「2BJ-JK03 JK03E 109・47.0×63.1」・/2026/2260508-dio110.html「8BJ-JK03 109」
  '1/130_9': { cc: 109, label: '2021年2月発売以降の Dio110（2BJ-JK03・8BJ-JK03）。Honda 公式ニュースリリース（2021・2026年）の主要諸元。2015〜2019年式（EBJ-JF58・2BJ-JF58）は Honda 公式ニュースリリース（2015・2019年）で 108cc、2011〜2013年式（EBJ-JF31）は 2011年のリリースで 107cc。2026-12-08 確認' },
  // 2026-12-09: 原付二種レジャー3車種も同じ型（出典は旧型 124・新型 123 だが差3%未満で「123cc」だけ）
  // CT125・ハンターカブ（1/999_117）
  // https://global.honda/jp/news/2020/2200320-ct125.html「2BJ-JA55 JA55E 124・52.4×57.9」（6/26発売）
  // https://global.honda/jp/news/2022/2221007-ct125.html「8BJ-JA65 JA65E 123・50.0×63.1」（12/15発売）・/2026/2260130-ct125.html「8BJ-JA65 123」
  '1/999_117': { cc: 123, label: '2022年12月発売以降の CT125・ハンターカブ（8BJ-JA65）。Honda 公式ニュースリリース（2022・2026年）の主要諸元。2020年6月発売の型（2BJ-JA55）は Honda 公式ニュースリリース（2020年）で 124cc。2026-12-09 確認' },
  // モンキー125（1/999_54）
  // https://global.honda/jp/news/2018/2180423-monkey125.html「2BJ-JB02 JB02E 124・52.4×57.9」（7/12発売）
  // https://global.honda/jp/news/2021/2210916-monkey125.html「8BJ-JB03 JB03E 123・50.0×63.1」（9/27発売）
  // https://global.honda/jp/news/2024/2240627-monkey125.html「8BJ-JB05 JB05E 123・50.0×63.1」（7/25発売）
  '1/999_54': { cc: 123, label: '2021年9月発売以降のモンキー125（8BJ-JB03・8BJ-JB05）。Honda 公式ニュースリリース（2021・2024年）の主要諸元。2018年7月発売の型（2BJ-JB02）は Honda 公式ニュースリリース（2018年）で 124cc。2026-12-09 確認' },
  // スーパーカブ C125（1/999_55）。出典には年式不明の 125 もある
  // https://global.honda/jp/news/2018/2180628-supercubc125.html「2BJ-JA48 JA48E 124・52.4×57.9」（9/14発売）
  // https://global.honda/jp/news/2021/2210916-supercubc125.html「8BJ-JA58 JA58E 123・50.0×63.1」（9/27発売）
  // https://global.honda/jp/news/2026/2260130-c125.html「8BJ-JA71 JA71E 123・50.0×63.1」（3/6発売）
  '1/999_55': { cc: 123, label: '2021年9月発売以降のスーパーカブ C125（8BJ-JA58・8BJ-JA71）。Honda 公式ニュースリリース（2021・2026年）の主要諸元。2018年9月発売の型（2BJ-JA48）は Honda 公式ニュースリリース（2018年）で 124cc。2026-12-09 確認' },
  // 2026-12-10: 出典の年式ページに 648/649（CB650R・CBR650R）、124/124.9（CB125R）が混在し、
  // 「（2024年式の値）」表示だった車種。Honda 公式は全型式で同じ値
  // CB650R（1/999_76）・CBR650R（1/999_77）
  // https://global.honda/jp/news/2019/2190121-cbr650r.html「CBR650R 2BL-RH03 648・67.0×46.0」（3/15発売）
  // https://global.honda/jp/news/2020/2201211-cb650r.html「CB650R/CBR650R 2BL-RH03 648・67.0×46.0」（2021/1/28発売）
  // https://global.honda/jp/news/2024/2240411-cb650r.html「CB650R/CBR650R（E-Clutch 含む）8BL-RH17 648・67.0×46.0」
  // https://www.honda.co.jp/CB650R/spec/ 主要諸元（2024年4月現在）8BL-RH17 648
  '1/999_76': { cc: 648, label: 'CB650R・CB650R E-Clutch（2BL-RH03・8BL-RH17）。Honda 公式ニュースリリース（2020・2024年）と製品ページの主要諸元（2024年4月現在）。2026-12-10 確認' },
  '1/999_77': { cc: 648, label: 'CBR650R・CBR650R E-Clutch（2BL-RH03・8BL-RH17）。Honda 公式ニュースリリース（2019・2020・2024年）の主要諸元。2026-12-10 確認' },
  // CB125R（1/999_43）
  // https://global.honda/jp/news/2018/2180308-cb125r.html「2BJ-JC79 124・58.0×47.2」（3/9発売）
  // https://global.honda/jp/news/2021/2210319-cb125r.html「8BJ-JC91 124・57.3×48.4」（4/22発売）・/2024/2240404-cb125r.html「8BJ-JC91 124」
  '1/999_43': { cc: 124, label: 'CB125R（2BJ-JC79・8BJ-JC91）。Honda 公式ニュースリリース（2018・2021・2024年）の主要諸元。2026-12-10 確認' },
  // 2026-12-11: 出典の年式ページに 1082/1084（NT1100）、754/755（XL750 TRANSALP）が混在（差3%未満で1つの値に束ねて表示）。
  // Honda 公式は全型式で同じ値
  // NT1100（1/999_155）
  // https://global.honda/jp/news/2021/2211217-nt1100.html「8BL-SC84 SC84E 1,082・92.0×81.4」（2022/3/17発売）
  // https://global.honda/jp/news/2023/2231012-nt1100.html「8BL-SC84 SC84E 1,082・92.0×81.4」（11/24発売）
  // https://global.honda/jp/news/2024/2241212-nt1100.html「8BL-SC90 SC88E 1,082・92.0×81.4」（2025/1/23発売）
  '1/999_155': { cc: 1082, label: 'NT1100（8BL-SC84・8BL-SC90）。Honda 公式ニュースリリース（2021・2023・2024年）の主要諸元。2026-12-11 確認' },
  // XL750 TRANSALP（1/999_163）
  // https://global.honda/jp/news/2023/2230316-xl750.html「8BL-RD16 RD16E 754・87.0×63.5」（5/25発売）
  // https://global.honda/jp/news/2025/2250516-xl750.html「8BL-RD16 RD16E 754・87.0×63.5」（5/29発売）
  '1/999_163': { cc: 754, label: 'XL750 TRANSALP（8BL-RD16）。Honda 公式ニュースリリース（2023・2025年）の主要諸元。2026-12-11 確認' },
  // 2026-12-12: 出典の年式ページに 754/755（CB750 HORNET）、999/999.8（CB1000 HORNET）、1082/1084（アフリカツイン AS）が混在。
  // Honda 公式（国内）は全型式で同じ値
  // CB750 HORNET / E-Clutch（1/999_162）
  // https://global.honda/jp/news/2025/2250124-cb750.html「8BL-RH24 RH24E 754・87.0×63.5」（2/13発売）
  // https://global.honda/jp/news/2026/2260306-cb750.html「E-Clutch 8BL-RH24 RH24E 754・87.0×63.5」（4/16発売）
  // https://www.honda.co.jp/CB750/spec/ 主要諸元（2026年3月現在）8BL-RH24 754
  '1/999_162': { cc: 754, label: 'CB750 HORNET・CB750 HORNET E-Clutch（8BL-RH24）。Honda 公式ニュースリリース（2025・2026年）と製品ページの主要諸元（2026年3月現在）。2026-12-12 確認' },
  // CB1000 HORNET / SP（1/999_170）
  // https://global.honda/jp/news/2024/2241212-cb1000.html「HORNET/SP 共通 8BL-SC86 SC86E 999・76.0×55.1」（2025/1/23発売）
  // https://www.honda.co.jp/CB1000/spec/ 主要諸元（2024年12月現在）8BL-SC86 999
  '1/999_170': { cc: 999, label: 'CB1000 HORNET・CB1000 HORNET SP（8BL-SC86）。Honda 公式ニュースリリース（2024年）と製品ページの主要諸元（2024年12月現在）。2026-12-12 確認' },
  // CRF1100L Africa Twin Adventure Sports / ES（1/999_116）
  // https://global.honda/jp/news/2019/2191023-crf1100l.html「2BL-SD10 SD08E 1,082・92.0×81.4」（ES 2019/12/13・無印 2020/2/14 発売）
  // https://global.honda/jp/news/2022/2220113-crf1100l.html「Adventure Sports ES 8BL-SD10 SD08E 1,082・92.0×81.4」（1/27発売）
  // https://www.honda.co.jp/CRF1100L/spec/ 主要諸元（2026年1月現在）Adventure Sports ES DCT 8BL-SD15 1,082
  '1/999_116': { cc: 1082, label: 'CRF1100L Africa Twin Adventure Sports・ES（2BL-SD10・8BL-SD10・8BL-SD15）。Honda 公式ニュースリリース（2019・2022年）と製品ページの主要諸元（2026年1月現在）。2026-12-12 確認' },
  // 2026-12-13: 旧車2車種。出典の年式ページに 995/996（VTR1000F）、399/398/408（CB400FOUR）が混在し、本番は「995cc」「399cc」だけだった
  // VTR1000F ファイアーストーム（1/68_6）
  // https://global.honda/jp/news/1997/2970327f.html「ファイアーストーム SC36 総排気量 995・98.0×66.0」（1997/3/27 リリース・4/21発売）
  // https://www.honda.co.jp/factbook/motor/VTR1000F/199612/vtr96-018.html「VTR1000F（EDタイプ）総排気量 996・98×66」（1996年12月 プレスインフォメーション・欧州仕様）
  '1/68_6': { cc: 995, label: '国内仕様のファイアーストーム（SC36）。Honda 公式ニュースリリース（1997年3月）の主要諸元・98.0×66.0mm。欧州仕様の VTR1000F（EDタイプ）は Honda 公式プレスインフォメーション（1996年12月）で 996cc。2026-12-13 確認' },
  // CB400FOUR（1/7_14）
  // https://global.honda/jp/news/1997/2970327c.html「CB400 FOUR NC36 総排気量 399・55.0×42.0」（1997/3/27 リリース・4/21発売）
  // https://global.honda/jp/news/1974/2741203f.html「ドリームCB400FOUR 408・51.0×50.0」（昭和49年12月4日発売）
  // https://global.honda/jp/news/1976/2760305.html「CB400FOUR-I・II 排気量 398・51.0×48.8」（昭和51年3月6日発売）
  '1/7_14': { cc: 399, label: '1997年4月発売の CB400 FOUR（NC36）。Honda 公式ニュースリリース（1997年）の主要諸元・55.0×42.0mm。1974年発売のドリーム CB400FOUR は Honda 公式ニュースリリース（1974年）で 408cc、1976年発売の CB400FOUR-I・II は同（1976年）で 398cc。2026-12-13 確認' },
  // 2026-12-14: VT250F（1/70_1）。出典の年式ページは 1982〜1985年式 248・1986〜1987年式 249 だが、差3%未満で「249cc」だけが出ていた
  // https://global.honda/jp/news/1982/2820525.html「ホンダ VT250F エンジン MC08E 総排気量 248・60.0×44.0」（1982/5/25 リリース・6/10発売）
  // https://global.honda/jp/news/1984/2840210.html「ホンダ・VT250F MC08 総排気量 248・60.0×44.0」（2/11発売）
  // https://global.honda/jp/news/1986/2860409v.html「ホンダ・VT250F MC15 総排気量 249・60.0×44.1」（4/23発売）
  // https://global.honda/jp/news/1987/2870128v.html「ホンダ・VT250F MC15 総排気量 249」（1/29発売）
  '1/70_1': { cc: 249, label: '1986年4月発売以降の VT250F（MC15）。Honda 公式ニュースリリース（1986・1987年）の主要諸元・60.0×44.1mm。1982年発売の VT250F と1984年発売のモデル（MC08）は Honda 公式ニュースリリース（1982・1984年）で 248cc・60.0×44.0mm。2026-12-14 確認' },
  // 2026-12-17: CR250R（1/15_6）。出典の年式ページは 1978〜1980年式 247／1981〜1985年式 246／1986〜1988年式 249／1989〜2005年式 249.3 だが、
  // 差3%未満で同じ値扱いになり「249.3cc」だけが出ていた → 型式別に（Honda 公式ニュースリリースの主要諸元を WebFetch）
  // https://global.honda/jp/news/1977/2771125.html「エルシノア CR250R 空冷2サイクル単気筒 247・70.0×64.4」（11/26発売）
  // https://global.honda/jp/news/1979/2791016.html「CR250R 247・70.0×64.4」（10/16発売）
  // https://global.honda/jp/news/1984/2840920.html「CR250R 水冷2サイクル 246・66.0×72.0」（9/21発売）
  // https://global.honda/jp/news/1985/2850919.html「CR250R 水冷2サイクル単気筒 249・66.4×72」（9/20発売）
  // https://global.honda/jp/news/1991/2910730.html「CR250R 249.3・66.4×72.0」（8/10発売）
  // バイアルスTL125（1/143_2・出典 1973年式 122／1975年式 124）は Honda 公式の資料が見つからず未対応（12/17 時点）
  '1/15_6': { cc: 249.3, label: '1991年8月発売の CR250R。Honda 公式ニュースリリース（1991年）の主要諸元・66.4×72.0mm。1985年9月発売のモデルは同（1985年）で 249cc・66.4×72mm、1984年9月発売のモデルは同（1984年）で 246cc・66.0×72.0mm、1977年11月発売のエルシノア CR250R と1979年10月発売のモデルは同（1977・1979年）で 247cc・70.0×64.4mm。2026-12-17 確認' },
  // 2026-12-18: CB1100 シリーズ（1/7_37 CB1100・1/7_74 CB1100EX・1/7_80 CB1100RS）。出典は全年式 1140 で一致していたが、
  // 年式ページに値の無い年式があり「1140cc（2019年式の値）」「1140cc（2021年式の値）」と出ていた → Honda 公式ニュースリリースの主要諸元（WebFetch）で確認元を表示
  // https://global.honda/jp/news/2010/2100226-cb1100.html「EBL-SC65 SC65E 1,140・73.5×67.2」（Type I 3/11・Type II 6/4発売）
  // https://global.honda/jp/news/2014/2140207-cb1100.html「CB1100・CB1100 EX EBL-SC65 SC65E 1,140・73.5×67.2」（2/20発売）
  // https://global.honda/jp/news/2017/2170119-cb1100.html「CB1100・EX・RS 2BL-SC65 SC65E 1,140・73.5×67.2」（1/20発売）
  // https://global.honda/jp/news/2021/2211008-cb1100.html「EX・RS Final Edition 2BL-SC65 SC65E 1,140・73.5×67.2」（RS 10/28・EX 11/25発売）
  '1/7_37': { cc: 1140, label: 'CB1100（EBL-SC65・2BL-SC65）。Honda 公式ニュースリリース（2010・2014・2017年）の主要諸元・73.5×67.2mm。2026-12-18 確認' },
  '1/7_74': { cc: 1140, label: 'CB1100 EX（EBL-SC65・2BL-SC65）。Honda 公式ニュースリリース（2014・2017・2021年）の主要諸元・73.5×67.2mm。2026-12-18 確認' },
  '1/7_80': { cc: 1140, label: 'CB1100 RS（2BL-SC65）。Honda 公式ニュースリリース（2017・2021年）の主要諸元・73.5×67.2mm。2026-12-18 確認' },
  // 2026-11-18: スズキ公式 SUZUKI DIGITAL LIBRARY（二輪車車種紹介）の主要諸元
  // https://www.suzuki.co.jp/suzuki_digital_library/2_moto/ss2_009.html「1988 WOLF（RGV250Γのエンジンをベース）総排気量 249cc・56×50.6」
  // 出典カタログは 1989・1990年式 249、1988年式だけ 219 で「1988年式は 219cc」と出ていた
  '3/86_5': { cc: 249, label: '1988年発売モデル。スズキ公式（SUZUKI DIGITAL LIBRARY）の主要諸元。2026-11-18 確認' },
  // 2026-11-19: カワサキ公式の主要諸元。出典カタログも 2014〜2017年式 399・2018年式以降 398 だが、
  // 差3%未満で同じ値扱いになり「398cc」だけが出ていた
  // https://www.kawasaki-motors.com/ja-jp/motorcycle/ninja/sport/ninja-400/2027-ninja-400「8BL-EX400L 総排気量 398cm³・70.0×51.8」
  // 旧型: 公式 /mc/lineup/ninja400/ の保存版（Wayback 2016/6/1 取得）「2016年モデル EBL-EX400E 総排気量 399cm³・68.4×54.3」
  '4/99_8': { cc: 398, label: '2018年式以降（現行 2027年モデル 8BL-EX400L）。カワサキ公式の主要諸元。2026-11-19 確認。旧型の 2016年モデル（EX400E）は同社公式（保存版）で 399cc、出典カタログでは 2014〜2017年式 399cc' },
  // 2026-11-20: ヤマハ発動機公式 コミュニケーションプラザ展示コレクション（販売当時の諸元）
  // https://global.yamaha-motor.com/jp/showroom/cp/collection/xj750e/「1981年 XJ750E 空冷・4ストローク・DOHC・並列4気筒 748cm³」
  // 出典カタログは 1981年式 748・1983年式 749 だが、差3%未満で同じ値扱いになり「749cc」だけが出ていた（1983年式の公式諸元は未確認）
  '2/83_24': { cc: 748, label: '1981年式。ヤマハ発動機公式（コミュニケーションプラザ展示コレクション）の諸元。2027-01-01 確認。出典カタログでは 1983年式 749cc（公式では未確認）' },
  // 2026-11-21: ピアッジオ博物館（Museo Piaggio・ピアッジオ社の財団が運営）の収蔵車の諸元
  // https://www.museopiaggio.it/it/collezioni/1-vespa/22-125-primavera-vma2t「125 Primavera (VMA2T) 1967 Alesaggio 55 mm Corsa 51 mm Cilindrata 121,17 cc」
  // https://www.museopiaggio.it/it/collezioni/1-vespa/28-125-et3-primavera-vmb1t「125 ET3 Primavera (VMB1T) 1976 … Cilindrata 121,16 cc」
  // 出典カタログ（1968・1976年式）は 125cc＝車名の排気量クラスの値
  // 2026-11-22: 輸入元ピアッジオ グループ ジャパンの RS4 125 の主要諸元（どちらも「総排気量 124cc・58 x 47 mm」）
  // https://www.piaggio.co.jp/2016PR/PGJ16-006.pdf「RS4 125/50 レプリカ主要諸元」（2016年5月入荷）
  // http://www.piaggio.co.jp/aprilia/product/rs4_125/ の保存版（Wayback 2014/2/8 取得）
  // 出典カタログは 2012〜2014年式 124.0・2018年式 124.2 で、差3%未満のため「124.2cc」だけが出ていた。
  // 124.2 は同じ 58×47mm の RX125/SX125 の輸入元リリース値で、RS4 125 としては公式で未確認
  '11/31_1': { cc: 124, label: 'RS4 125。輸入元ピアッジオ グループ ジャパンの主要諸元（2016年リリース・2014年の製品ページ）・58×47mm。2026-11-22 確認。出典カタログでは 2018年式 124.2cc（公式では未確認）' },
  '17/3_5': { cc: 121.17, label: '125 Primavera（VMA2T）。ピアッジオ博物館（Museo Piaggio）の収蔵車の諸元・55×51mm。2027-01-01 確認。1976年の 125 ET3 Primavera（VMB1T）は同館で 121.16cc。出典カタログでは 125cc' },
}

export function displacementText(m: Model): string | undefined {
  if (!m.displacement_cc) return undefined
  const official = OFFICIAL_CC[`${m.maker_id}/${m.model_id}`]
  if (official) return official.cc === null ? `なし（${official.label}）` : `${official.cc}cc（${official.label}）`
  const base = `${m.displacement_cc}cc`
  if (!dispCache) {
    const f = path.join(process.cwd(), 'data', 'displacement-years.json')
    dispCache = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : {}
  }
  const d = dispCache![`${m.maker_id}/${m.model_id}`]
  // 年式別の確認データが無い／車種トップの値が掲載値と違う（取得日以降に出典が変わった）ものは従来表示
  if (!d || !d.top_cc || d.top_cc !== m.displacement_cc || !d.variants.length) return base
  const known = d.variants.filter((v) => v.cc && v.year) as { year: number; cc: number }[]
  const cl = clusterCc([d.top_cc, ...known.map((v) => v.cc)])
  const topKey = cl.get(d.top_cc)!
  // 値が読めなかった年式、または年式不明で値が違うものは「未確認」
  const unknown = d.variants.filter((v) => !v.cc || (!v.year && cl.get(v.cc) !== topKey)).length
  const differs = known.some((v) => cl.get(v.cc) !== topKey)
  if (!differs && !unknown) return base
  const topYear = d.top_year ?? known.filter((v) => v.cc === d.top_cc).map((v) => v.year).sort((a, b) => b - a)[0]
  if (!topYear) return base
  if (!differs || YEAR_ONLY_MAKERS.has(m.maker_id)) return `${base}（${topYear}年式の値）`
  const { groups, overlap } = groupByCc(known.map((v) => ({ year: v.year, key: cl.get(v.cc)! })))
  const same = groups.get(topKey) ?? ''
  const others = [...groups.entries()]
    .filter(([k]) => k !== topKey)
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([k, label]) => `${label}年式は ${k}`)
    .join('、')
  return `${base}（${same || topYear}年式。${others}${overlap ? '。同じ年式に排気量の違う仕様があります' : ''}${unknown ? '。その他の年式は未確認' : ''}）`
}
