import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Overview() {
  const t = useT();
  return <PageHeader title={t("overview.title")} />;
}
