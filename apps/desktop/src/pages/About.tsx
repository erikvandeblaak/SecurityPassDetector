import { PageHeader } from "../components/ui";
import { useT } from "../i18n";

export default function About() {
  const t = useT();
  return <PageHeader title={t("about.title")} />;
}
