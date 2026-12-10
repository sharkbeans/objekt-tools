import { notFound } from "next/navigation";
import { InventoryValueDebug } from "./inventory-value-debug";

export const metadata = { title: "Inventory value (dev) | objekt.my" };

export default function InventoryValueDevPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <InventoryValueDebug />;
}
