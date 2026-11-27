import { Button } from "../components/ui";
import { useAppStore } from "../store/app";

export default function Onboarding() {
  const setOnboarded = useAppStore((s) => s.setOnboarded);
  return <Button onClick={() => setOnboarded(true)}>Continue</Button>;
}
