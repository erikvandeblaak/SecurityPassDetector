import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Live() {
  const t = useT();
  return <PageHeader title={t("live.title")} />;
}
