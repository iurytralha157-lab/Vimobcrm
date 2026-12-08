import { redirect } from "next/navigation";
import { connection } from "next/server";
import PropertyMapScreen from "@/components/features/properties/map/PropertyMapScreen";
import { PermissionBoundary } from "@/components/shared/access/PermissionBoundary";
import { FEATURES } from "@/config/constants";

export default async function PropertyMapPage() {
  if (!FEATURES.ENABLE_PROPERTY_MAP) redirect("/properties");

  await connection();
  const basemapKey = process.env.CARTO_BASEMAP_API_KEY?.trim() || null;

  return (
    <PermissionBoundary title="Mapa de imóveis" anyOf={["property_view", "property_manage"]}>
      <PropertyMapScreen basemapKey={basemapKey} />
    </PermissionBoundary>
  );
}
