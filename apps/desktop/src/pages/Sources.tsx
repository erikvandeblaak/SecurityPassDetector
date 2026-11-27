import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Sources() {
  const t = useT();
  return <PageHeader title={t("sources.title")} />;
}
