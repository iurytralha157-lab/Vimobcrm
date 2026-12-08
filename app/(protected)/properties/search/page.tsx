import PropertyLeadSearchScreen from "@/components/features/properties/search/PropertyLeadSearchScreen";
import { PermissionBoundary } from "@/components/shared/access/PermissionBoundary";

export default function PropertyLeadSearchPage() {
  return (
    <PermissionBoundary title="Buscar imóvel" anyOf={["property_view", "property_manage"]}>
      <PropertyLeadSearchScreen />
    </PermissionBoundary>
  );
}
