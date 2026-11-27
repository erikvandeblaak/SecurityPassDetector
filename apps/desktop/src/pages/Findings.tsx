import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Findings() {
  const t = useT();
  return <PageHeader title={t("findings.title")} />;
}
