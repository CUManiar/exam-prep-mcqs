export interface CaSource {
  title: string;
  url: string;
  publisher: string;
  date: string;
}

export function matchesEvidence(excerpt: string, evidence: unknown) {
  if (typeof evidence !== "string") return false;
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-")
      .replace(/\s+/g, " ")
      .trim();
  const phrase = normalize(evidence);
  return (
    phrase.length >= 15 &&
    phrase.split(" ").length <= 12 &&
    normalize(excerpt).includes(phrase)
  );
}

type Article = CaSource & { excerpt: string };

const day = 86400000;
function indiaDate(date: Date) {
  return new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

export function quizPeriod(
  period: string,
  specificDate: string,
  now = new Date(),
) {
  const today = indiaDate(now);
  const midnight = Date.parse(today);
  const mondayOffset = (new Date(midnight).getUTCDay() + 6) % 7;
  const ago = (days: number) =>
    new Date(midnight - days * day).toISOString().slice(0, 10);
  switch (period) {
    case "Specific Date":
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(specificDate) ||
        !Number.isFinite(Date.parse(specificDate)) ||
        new Date(specificDate).toISOString().slice(0, 10) !== specificDate ||
        specificDate > today
      )
        return null;
      return [specificDate, specificDate] as const;
    case "Last Week":
      return [ago(mondayOffset + 7), ago(mondayOffset + 1)] as const;
    case "Last 2 Weeks":
      return [ago(13), today] as const;
    case "Monthly Roundup":
      return [today.slice(0, 7) + "-01", today] as const;
    case "Today":
      return [today, today] as const;
    default:
      return [ago(mondayOffset), today] as const;
  }
}

function decodeEntities(value: string) {
  const named: Record<string, string> = {
    amp: "&",
    nbsp: " ",
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    lsquo: "‘",
    rsquo: "’",
    ldquo: "“",
    rdquo: "”",
    ndash: "–",
    mdash: "—",
  };
  return value
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/&([a-z]+);/gi, (m, key) => named[key.toLowerCase()] ?? m);
}

function plain(value: string) {
  return decodeEntities(
    value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

async function read(url: string) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 900 },
  });
  if (!res.ok) throw new Error("News feed unavailable");
  return res;
}

async function pib(): Promise<Article[]> {
  const xml = await (
    await read("https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=1")
  ).text();
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].flatMap(
    ([, item]) => {
      const field = (tag: string) =>
        plain(
          item.match(
            new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">", "i"),
          )?.[1] ?? "",
        );
      const date = new Date(field("pubDate"));
      const url = field("link").replace(/^http:/i, "https:");
      if (
        !/^https:\/\/(?:www\.)?pib\.gov\.in\//i.test(url) ||
        !Number.isFinite(date.getTime())
      )
        return [];
      return [
        {
          publisher: "PIB",
          url,
          title: field("title"),
          date: indiaDate(date),
          excerpt: field("description").slice(0, 900),
        },
      ];
    },
  );
}

async function news(
  host: string,
  publisher: string,
  start: string,
  end: string,
): Promise<Article[]> {
  const query = new URLSearchParams({
    after: start + "T00:00:00+05:30",
    before: end + "T23:59:59+05:30",
    per_page: "60",
    _fields: "link,title,date,content",
  });
  const rows = await (
    await read("https://" + host + "/wp-json/wp/v2/posts?" + query)
  ).json();
  return rows.flatMap(
    (row: {
      link: string;
      title: { rendered: string };
      date: string;
      content: { rendered: string };
    }) => {
      if (
        !(
          row.link?.startsWith("https://" + host + "/") ||
          row.link?.startsWith("https://www." + host + "/")
        ) ||
        !row.content?.rendered
      )
        return [];
      return [
        {
          publisher,
          url: row.link,
          title: plain(row.title.rendered),
          date: row.date.slice(0, 10),
          excerpt: plain(row.content.rendered).slice(0, 900),
        },
      ];
    },
  );
}

export async function loadCaSources(
  start: string,
  end: string,
  topics: string,
) {
  const feeds = await Promise.allSettled([
    pib(),
    news("newsonair.gov.in", "Akashvani", start, end),
    news("ddnews.gov.in", "DD News", start, end),
  ]);
  const words = topics
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);
  const eligible = feeds
    .flatMap((f) => (f.status === "fulfilled" ? f.value : []))
    .filter(
      (a) =>
        a.date >= start && a.date <= end && a.title && a.excerpt.length >= 80,
    );
  return Array.from(new Map(eligible.map((a) => [a.url, a])).values())
    .map((a) => ({
      a,
      rank:
        Math.random() +
        words.filter((w) =>
          (a.title + " " + a.excerpt).toLowerCase().includes(w),
        ).length,
    }))
    .sort((x, y) => y.rank - x.rank)
    .slice(0, 24)
    .map(({ a }) => a);
}
