import { common } from "./common";
import { overview } from "./overview";
import { findings } from "./findings";
import { sources } from "./sources";
import { projects } from "./projects";
import { live } from "./live";
import { exposure } from "./exposure";
import { privacy } from "./privacy";
import { rules } from "./rules";
import { remediation } from "./remediation";
import { reports } from "./reports";
import { diagnostics } from "./diagnostics";
import { settings } from "./settings";
import { about } from "./about";
import { onboarding } from "./onboarding";

export const en = {
  ...common,
  overview,
  findings,
  sources,
  projects,
  live,
  exposureMap: exposure,
  privacy,
  rules,
  remediation,
  reports,
  diagnostics,
  settings,
  about,
  onboarding,
};
