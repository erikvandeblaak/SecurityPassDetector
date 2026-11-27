import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Diagnostics() {
  const t = useT();
  return <PageHeader title={t("diagnostics.title")} />;
}
