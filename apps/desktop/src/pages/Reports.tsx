import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Reports() {
  const t = useT();
  return <PageHeader title={t("reports.title")} />;
}
