import {
  Boxes, CircleAlert, ClipboardCheck, Fuel, Gauge, HardHat, Layers, NotebookPen,
  Package, SlidersHorizontal, Truck, Users, Wallet, Warehouse, Weight, type LucideIcon,
} from "lucide-react-native";

const registerIcons: ReadonlyMap<string, LucideIcon> = new Map([
  ["on-site", ClipboardCheck], ["machinery", Truck], ["daily-machinery-usage", Gauge], ["machinery-usage", Gauge],
  ["diesel", Fuel], ["employees", Users], ["non-technical-employees", Users], ["attendance", ClipboardCheck],
  ["labour", HardHat], ["materials", Package], ["inventory", Layers], ["steel", Weight], ["cement", Boxes],
  ["fine-aggregate", Package], ["coarse-aggregate", Package], ["accounts", Wallet], ["work", NotebookPen],
  ["stores", Warehouse], ["issues", CircleAlert],
]);

export const trackingRegisterIcon = (id: string) => registerIcons.get(id) ?? SlidersHorizontal;
