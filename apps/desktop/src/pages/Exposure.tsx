import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Exposure() {
  const t = useT();
  return <PageHeader title={t("exposure.title")} />;
}
