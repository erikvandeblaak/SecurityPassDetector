import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Remediation() {
  const t = useT();
  return <PageHeader title={t("remediation.title")} />;
}
