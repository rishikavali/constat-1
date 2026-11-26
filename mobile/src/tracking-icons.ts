import {
  Boxes, CircleAlert, ClipboardCheck, Fuel, Gauge, HardHat, Layers, NotebookPen,
  Package, SlidersHorizontal, Truck, Users, Wallet, Warehouse, Weight, type LucideIcon,
} from "lucide-react-native";

// Use stable IDs, as the website's app shell does. The default Workforce
// group has ID "Attendance", so it uses the shared fallback there and here.
const groupIcons: ReadonlyMap<string, LucideIcon> = new Map([
  ["Machinery", Truck], ["Workforce", Users], ["Materials", Package], ["Accounts", Wallet],
  ["Daily Work", NotebookPen], ["Work Diary", NotebookPen], ["Site Operations", Warehouse],
]);

const registerIcons: ReadonlyMap<string, LucideIcon> = new Map([
  ["on-site", ClipboardCheck], ["machinery", Truck], ["daily-machinery-usage", Gauge], ["machinery-usage", Gauge],
  ["diesel", Fuel], ["employees", Users], ["non-technical-employees", Users], ["attendance", ClipboardCheck],
  ["labour", HardHat], ["materials", Package], ["inventory", Layers], ["steel", Weight], ["cement", Boxes],
  ["fine-aggregate", Package], ["coarse-aggregate", Package], ["accounts", Wallet], ["work", NotebookPen],
  ["stores", Warehouse], ["issues", CircleAlert],
]);

export const trackingGroupIcon = (id: string) => groupIcons.get(id) ?? SlidersHorizontal;
export const trackingRegisterIcon = (id: string) => registerIcons.get(id) ?? SlidersHorizontal;
