import { Drawer } from "./ui";
import { useAppStore } from "../store/app";

export function FindingDrawer() {
  const id = useAppStore((s) => s.selectedFinding);
  const close = useAppStore((s) => s.openFinding);
  return (
    <Drawer open={id !== null} onClose={() => close(null)} title={id}>
      <div className="p-5" />
    </Drawer>
  );
}
