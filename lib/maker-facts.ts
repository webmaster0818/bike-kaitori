/**
 * メーカー一覧に載せる公式情報。公式ページを開いて確認したものだけを書く（確認日つき）。
 * 国内公式がないメーカー（ビューエル）は、本国の公式サイト（当時のものは Internet Archive の保存版）で確認できた事実だけを載せる。
 */
export type MakerFact = { label: string; value: string; sourceName: string; sourceUrl: string; checkedAt: string }
export type MakerFacts = { heading: string; rows: MakerFact[]; notes: string[] }

const PGJ_ABOUT = 'https://www.piaggio.co.jp/aboutus.html'
const PGJ_TOP = 'https://www.piaggio.co.jp/'
const CHECKED = '2026-11-04'

const BUELL_2009 = 'https://web.archive.org/web/20091018045451/http://www.buell.com/en_us/company/news/detail.asp?news_id=1497'
const BUELL_2009_NAME = 'Buell 公式 buell.com ニュース（2009年10月15日・保存版）'
const B_CHECKED = '2026-12-01'

export const MAKER_FACTS: Record<string, MakerFacts> = {
  ピアジオ: {
    heading: 'ピアッジオの国内輸入元と公式情報',
    rows: [
      {
        label: '国内の輸入元',
        value: 'ピアッジオ グループ ジャパン 株式会社（イタリア Piaggio & C. S.p.A. 全額出資の日本法人）',
        sourceName: '同社 会社概要',
        sourceUrl: PGJ_ABOUT,
        checkedAt: CHECKED,
      },
      {
        label: '所在地',
        value: '東京都港区芝二丁目12番10号 タカナミビル1階',
        sourceName: '同社 会社概要',
        sourceUrl: PGJ_ABOUT,
        checkedAt: CHECKED,
      },
      {
        label: '業務内容',
        value: 'Piaggio & C. S.p.A. が製造するスクーター、モーターサイクル及び部品、ウェア等関連商品の輸入、販売',
        sourceName: '同社 会社概要',
        sourceUrl: PGJ_ABOUT,
        checkedAt: CHECKED,
      },
      {
        label: '取扱ブランド',
        value: 'ベスパ、モト・グッツィ、アプリリア、ピアッジオ',
        sourceName: '同社 会社概要',
        sourceUrl: PGJ_ABOUT,
        checkedAt: CHECKED,
      },
      {
        label: 'ピアッジオ Mymoover（発売時）',
        value: '3輪の原付二種スクーター。4ストローク水冷単気筒125cc。2022年7月1日発売、メーカー希望小売価格913,000円（消費税10%込）',
        sourceName: '同社 ニュースリリース PGJPR22-018（2022年6月30日）',
        sourceUrl: 'https://www.piaggio.co.jp/2022PR/PGJPR22-018.pdf',
        checkedAt: CHECKED,
      },
      {
        label: 'Ciao（チャオ）の国内での発表',
        value: '同社のプレスリリース一覧（2016〜2026年）の題名に Ciao（チャオ）の記載はありません',
        sourceName: '同社 プレスリリース一覧',
        sourceUrl: PGJ_TOP,
        checkedAt: CHECKED,
      },
      {
        label: 'Ciao 9T（1967年）の諸元',
        value: '2ストローク単気筒。内径38.4mm×行程43mm、排気量49.77cc',
        sourceName: 'Museo Piaggio（ピアッジオ博物館）',
        sourceUrl: 'https://museopiaggio.it/en/models/2-piaggio/55-ciao-9t',
        checkedAt: CHECKED,
      },
    ],
    notes: [
      '※Mymoover は上の流通台数の掲載車種ではありません。',
      '※上の一覧の CHIAO チャオの年式は特定しておりません。Ciao 9T の諸元は1967年のモデルの値です。',
      '※「ピアジオ」は出典カタログの表記、「ピアッジオ」は輸入元の表記です。',
      '※現行の取扱い車種は、公式サイトまたは正規販売店にてご確認ください。',
    ],
  },
  ビューエル: {
    heading: 'ビューエルの公式情報（本国の公式サイトで確認）',
    rows: [
      {
        label: '創業',
        value: '1983年、エリック・ビューエル（Erik Buell）が創業（Buell Motorcycle Company。米国ウィスコンシン州イーストトロイ）',
        sourceName: BUELL_2009_NAME,
        sourceUrl: BUELL_2009,
        checkedAt: B_CHECKED,
      },
      {
        label: 'ハーレーダビッドソンとの関係',
        value: '1998年から Harley-Davidson, Inc. の完全子会社',
        sourceName: BUELL_2009_NAME,
        sourceUrl: BUELL_2009,
        checkedAt: B_CHECKED,
      },
      {
        label: 'ブランドの終了',
        value: '2009年10月15日、Harley-Davidson, Inc. が Buell の製品ラインの終了を発表。生産は同年10月30日までに終える予定と案内',
        sourceName: BUELL_2009_NAME,
        sourceUrl: BUELL_2009,
        checkedAt: B_CHECKED,
      },
      {
        label: '生産台数',
        value: '創業から2009年10月の発表時点までに13万5,000台超',
        sourceName: BUELL_2009_NAME,
        sourceUrl: BUELL_2009,
        checkedAt: B_CHECKED,
      },
      {
        label: '終了発表時の部品・保証の案内',
        value: 'ハーレーダビッドソンが販売店を通じて補修部品とサービスを提供し、保証も通常どおり続けると案内（2009年10月15日時点）',
        sourceName: BUELL_2009_NAME,
        sourceUrl: BUELL_2009,
        checkedAt: B_CHECKED,
      },
      {
        label: 'Firebolt XB12R（2009年モデル）の諸元',
        value: '空冷・油冷・ファン冷却の4ストローク45度Vツイン（Thunderstorm）。内径88.90mm×行程96.82mm、排気量1203cc、圧縮比10.0:1、49mm DDFI III 燃料噴射。103HP／6,800rpm、113.9N·m／6,500rpm（北米 SAE J607）',
        sourceName: 'Buell 公式 2009 Firebolt XB12R Specifications（保存版 2009年9月22日）',
        sourceUrl: 'https://web.archive.org/web/20090922221144/http://www.buell.com/en_us/bikes/2009/XB12R/specifications.asp',
        checkedAt: B_CHECKED,
      },
      {
        label: 'Lightning X1（2000年モデル）の諸元',
        value: '空冷4ストローク45度Vツイン。排気量1203cc、内径88.8mm×行程96.8mm、圧縮比10:1、DDFI 燃料噴射。101hp／6,000rpm、乾燥重量199.6kg、燃料タンク15.8L',
        sourceName: 'Buell 公式 2000 Lightning X1 Specifications（保存版 2000年6月19日）',
        sourceUrl: 'https://web.archive.org/web/20000619144606/http://www.buell.com/00x1/specs.html',
        checkedAt: B_CHECKED,
      },
      {
        label: 'Thunderbolt S3（2000年モデル）の諸元',
        value: '空冷4ストローク45度Vツイン。排気量1203cc、内径88.8mm×行程96.8mm、圧縮比10:1、DDFI 燃料噴射。101hp／6,000rpm、乾燥重量204.1kg、燃料タンク20.4L',
        sourceName: 'Buell 公式 2000 Thunderbolt S3 Specifications（保存版 2000年6月6日）',
        sourceUrl: 'https://web.archive.org/web/20000606035445/http://buell.com/00s3/specs.html',
        checkedAt: B_CHECKED,
      },
      {
        label: 'Lightning S1（1997年モデル）の諸元',
        value: '空冷4ストローク45度Vツイン（OHV・1気筒2バルブ）。排気量1203cc、40mm ケーヒン CV キャブレター。91hp／5,800rpm、乾燥重量192.78kg',
        sourceName: 'Buell 公式 1997 S1 Lightning Specifications（保存版 2000年5月20日）',
        sourceUrl: 'https://web.archive.org/web/20000520061740/http://www.buell.com/s1/specs.html',
        checkedAt: B_CHECKED,
      },
      {
        label: '現在の Buell Motorcycle Co. の販売国',
        value: '公式サイトの Global Distribution ページは、米国外の販売国をカナダと英国と案内しています（日本の記載はありません）',
        sourceName: 'Buell Motorcycle Co. Global Distribution',
        sourceUrl: 'https://www.buellmotorcycle.com/global',
        checkedAt: B_CHECKED,
      },
    ],
    notes: [
      '※1983〜2009年の Buell Motorcycle Company の情報は、当時の公式サイト buell.com の保存版（Internet Archive）で確認しています。',
      '※上の一覧の車種の年式は特定しておりません。諸元は各ページに記載された年式のモデルの値です。',
      '※国内の正規輸入元は確認できていません。部品・整備の現在の対応は、販売店にご確認ください。',
    ],
  },
  MVアグスタ: {
    heading: 'MVアグスタ公式の現行ラインアップ（排気量・最高出力）',
    rows: [
      {
        label: 'ブルターレ（4気筒）',
        value: '1000 RS・1000 RR・1000 RR Assen（限定）は998cc・208hp。「Coming Soon」の表示の 1000・1000 RR は998cc・201hp、1000 ABT は998cc・208hp',
        sourceName: 'MV Agusta 公式サイト（日本向け・英語）',
        sourceUrl: 'https://www.mvagusta.com/jp/en',
        checkedAt: '2027-01-02',
      },
      {
        label: 'ブルターレ（3気筒）',
        value: '800 は798cc・113hp。RR Ottantesimo（限定）は801cc・140hp',
        sourceName: 'MV Agusta 公式サイト（日本向け・英語）',
        sourceUrl: 'https://www.mvagusta.com/jp/en',
        checkedAt: '2027-01-02',
      },
      {
        label: 'ドラッグスター',
        value: 'RR Ottantesimo（限定）のみで、801cc・140hp',
        sourceName: 'MV Agusta 公式サイト（日本向け・英語）',
        sourceUrl: 'https://www.mvagusta.com/jp/en',
        checkedAt: '2027-01-02',
      },
      {
        label: 'ツーリズモベローチェ',
        value: 'R・Lusso SCS とも798cc・110hp',
        sourceName: 'MV Agusta 公式サイト（日本向け・英語）',
        sourceUrl: 'https://www.mvagusta.com/jp/en',
        checkedAt: '2027-01-02',
      },
      {
        label: 'F3',
        value: 'R・RR は「Coming Soon」の表示で798cc・147hp。Competizione（限定）は798cc・160hp',
        sourceName: 'MV Agusta 公式サイト（日本向け・英語）',
        sourceUrl: 'https://www.mvagusta.com/jp/en',
        checkedAt: '2027-01-02',
      },
      {
        label: 'スーパーベローチェ',
        value: 'S は「Coming Soon」の表示で798cc・147hp。98（限定）は798cc・147hp、1000 Serie Oro・1000 Ago（限定）は998cc・208hp',
        sourceName: 'MV Agusta 公式サイト（日本向け・英語）',
        sourceUrl: 'https://www.mvagusta.com/jp/en',
        checkedAt: '2027-01-02',
      },
    ],
    notes: [
      '※上の流通台数の一覧にある F4・F4 1000R・F4 1078 RR・ブルターレ750S／910S／1090 R／1090 RR／800 RR・ドラッグスター800RC は、この現行ラインアップに名前がありません（2027年1月2日確認）。',
      '※ラッシュ（Rush）とエンデューロベローチェ（Enduro Veloce）は、上の流通台数の一覧に車種がないため省いています。',
      '※「限定」は公式サイトの Limited Edition、「Coming Soon」は発売前の表示です。日本での価格の記載は、このページにはありません。',
      '※数値は現行モデルのものです。中古車は年式により諸元が異なるため、各車種ページと車両の書類でご確認ください。',
    ],
  },
}
