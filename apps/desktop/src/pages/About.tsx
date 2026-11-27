// About: brand statement, installation facts, open-source components and known limitations.
// The website is deliberately plain text: the app blocks external navigation.

import { Info, ShieldCheck, WifiOff } from "lucide-react";
import { Logo } from "../components/Logo";
import { Badge, Card, PageHeader } from "../components/ui";
import { useT, type TKey } from "../i18n";
import { useAppStore } from "../store/app";

interface Component {
  name: string;
  license: string;
  use: TKey;
}

const RUST: readonly Component[] = [
  { name: "Tauri", license: "MIT OR Apache-2.0", use: "about.components.use.tauri" },
  { name: "serde", license: "MIT OR Apache-2.0", use: "about.components.use.serde" },
  { name: "regex", license: "MIT OR Apache-2.0", use: "about.components.use.regex" },
  { name: "aho-corasick", license: "MIT OR Unlicense", use: "about.components.use.ahocorasick" },
  { name: "rayon", license: "MIT OR Apache-2.0", use: "about.components.use.rayon" },
  { name: "walkdir", license: "MIT OR Unlicense", use: "about.components.use.walkdir" },
  { name: "rusqlite / SQLite", license: "MIT / Public Domain", use: "about.components.use.rusqlite" },
  { name: "ruzstd", license: "MIT", use: "about.components.use.ruzstd" },
  { name: "hmac / sha2", license: "MIT OR Apache-2.0", use: "about.components.use.hmac" },
  { name: "notify", license: "CC0-1.0", use: "about.components.use.notify" },
];

const JS: readonly Component[] = [
  { name: "React", license: "MIT", use: "about.components.use.react" },
  { name: "Apache ECharts", license: "Apache-2.0", use: "about.components.use.echarts" },
  { name: "TanStack Table / Virtual", license: "MIT", use: "about.components.use.tanstack" },
  { name: "zustand", license: "MIT", use: "about.components.use.zustand" },
  { name: "Lucide", license: "ISC", use: "about.components.use.lucide" },
  { name: "Tailwind CSS", license: "MIT", use: "about.components.use.tailwind" },
  { name: "Inter", license: "OFL-1.1", use: "about.components.use.inter" },
  { name: "JetBrains Mono", license: "OFL-1.1", use: "about.components.use.jetbrains" },
];

const LIMITATIONS = ["l1", "l2", "l3", "l4", "l5", "l6"] as const;

function ComponentTable({ title, items }: { title: string; items: readonly Component[] }) {
  const t = useT();
  const th = "px-5 py-2 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle";
  return (
    <table className="w-full border-collapse text-[13px]">
      <caption className="px-5 pb-2 pt-4 text-left text-[13px] font-semibold tracking-tight">{title}</caption>
      <thead>
        <tr className="border-y border-line">
          <th scope="col" className={th}>
            {t("about.components.component")}
          </th>
          <th scope="col" className={th}>
            {t("about.components.purpose")}
          </th>
          <th scope="col" className={th}>
            {t("about.components.license")}
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((c) => (
          <tr key={c.name} className="border-b border-line/60 last:border-0">
            <th scope="row" className="whitespace-nowrap px-5 py-2.5 text-left font-medium">
              {c.name}
            </th>
            <td className="px-5 py-2.5 text-fg-muted">{t(c.use)}</td>
            <td className="whitespace-nowrap px-5 py-2.5">
              <span className="spd-mono text-[12px] text-fg-muted">{c.license}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-line/60 py-2.5 last:border-0">
      <dt className="text-[13px] text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] text-fg">{children}</dd>
    </div>
  );
}

export default function About() {
  const t = useT();
  const info = useAppStore((s) => s.info);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader icon={Info} title={t("about.title")} />

      <section className="spd-card spd-glow relative overflow-hidden px-8 py-10" aria-labelledby="about-name">
        <div className="flex flex-col items-center gap-8 text-center md:flex-row md:items-center md:gap-10 md:text-left">
          <Logo className="h-32 w-auto shrink-0 text-fg" />
          <div className="min-w-0">
            <h2 id="about-name" className="text-[34px] font-semibold leading-tight tracking-[-0.02em]">
              {t("about.name")}
            </h2>
            <p className="mt-1 text-[17px] font-medium text-accent">{t("about.category")}</p>
            <p className="mt-5 text-[15px] text-fg">{t("about.developer")}</p>
            <p className="mt-1">
              <span className="sr-only">{t("about.websiteLabel")}: </span>
              <span className="spd-mono select-all text-[14px] text-sky" title={t("about.websiteNote")}>
                {t("about.website")}
              </span>
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-1 text-[14px] font-medium text-fg md:justify-start">
              <span>{t("about.poweredBy")}</span>
              <span>{t("about.privacy")}</span>
            </div>
          </div>
        </div>
        <p className="mt-8 border-t border-line pt-5 text-center text-[15px] italic text-fg-muted md:text-left">“{t("app.tagline")}”</p>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t("about.facts.title")}>
          <dl className="pt-1">
            <Fact label={t("about.facts.version")}>
              <span className="spd-mono text-[12px]">{info?.version ?? "—"}</span>
            </Fact>
            <Fact label={t("about.facts.rulesVersion")}>
              <span className="spd-mono text-[12px]">{info?.rules_version ?? "—"}</span>
            </Fact>
            <Fact label={t("about.facts.rules")}>
              <span className="tabular-nums">{info?.rules ?? "—"}</span>
            </Fact>
            <Fact label={t("about.facts.license")}>
              <span className="spd-mono text-[12px]">{t("about.facts.licenseValue")}</span>
            </Fact>
            <Fact label={t("about.facts.platform")}>
              <span className="spd-mono text-[12px]">{info?.platform ?? "—"}</span>
            </Fact>
            <Fact label={t("about.facts.mode")}>{info?.demo ? <Badge tone="warn">{t("about.facts.modeDemo")}</Badge> : t("about.facts.modeReal")}</Fact>
          </dl>
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[13px]">
            <WifiOff className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <div>
              <div className="font-medium">{t("about.facts.network")}</div>
              <div className="text-fg-muted">{t("about.facts.networkValue")}</div>
              <div className="mt-1 text-xs text-fg-muted">{t("about.websiteNote")}</div>
            </div>
          </div>
        </Card>

        <Card title={t("about.limitations.title")}>
          <ul className="space-y-2.5 pt-1">
            {LIMITATIONS.map((k) => (
              <li key={k} className="flex items-start gap-2.5 text-[13px] leading-relaxed">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
                <span>{t(`about.limitations.${k}`)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title={t("about.components.title")} subtitle={t("about.components.subtitle")} padded={false}>
        <div className="grid gap-x-0 lg:grid-cols-2 lg:divide-x lg:divide-line">
          <ComponentTable title={t("about.components.rust")} items={RUST} />
          <ComponentTable title={t("about.components.js")} items={JS} />
        </div>
        <p className="border-t border-line px-5 py-3 text-xs text-fg-muted">{t("about.components.more")}</p>
      </Card>
    </div>
  );
}
