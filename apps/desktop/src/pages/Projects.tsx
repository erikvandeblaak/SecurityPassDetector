import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function Projects() {
  const t = useT();
  return <PageHeader title={t("projects.title")} />;
}
