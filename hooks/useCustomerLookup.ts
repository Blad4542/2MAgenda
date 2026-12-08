import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { lookupCustomer, getCustomerVehicles, type VehicleRecord } from "@/utils/customers";

interface VehicleFields {
  make: string;
  model: string;
  year: string;
}

interface LookupResult {
  customer: { id: string; name: string } | null;
  vehicles: VehicleRecord[];
  firstVehicle: VehicleRecord | null;
}

const initialVehicleFields: VehicleFields = { make: "", model: "", year: "" };

export function useCustomerLookup(supabase: SupabaseClient) {
  const [customerVehicles, setCustomerVehicles] = useState<VehicleRecord[]>([]);
  const [isNewVehicle, setIsNewVehicle] = useState(true);
  const [vehicleFields, setVehicleFields] = useState<VehicleFields>(initialVehicleFields);

  const lookup = async (phone: string): Promise<LookupResult> => {
    try {
      const match = await lookupCustomer(supabase, phone);
      if (!match) {
        setCustomerVehicles([]);
        setIsNewVehicle(true);
        return { customer: null, vehicles: [], firstVehicle: null };
      }
      const vehicles = await getCustomerVehicles(supabase, match.id);
      setCustomerVehicles(vehicles);
      setIsNewVehicle(vehicles.length === 0);
      const firstV = vehicles[0] ?? null;
      if (firstV) {
        setVehicleFields({
          make: firstV.make ?? "",
          model: firstV.model ?? "",
          year: firstV.year ? String(firstV.year) : "",
        });
      }
      return { customer: match, vehicles, firstVehicle: firstV };
    } catch {
      setCustomerVehicles([]);
      setIsNewVehicle(true);
      return { customer: null, vehicles: [], firstVehicle: null };
    }
  };

  const reset = () => {
    setCustomerVehicles([]);
    setIsNewVehicle(true);
    setVehicleFields(initialVehicleFields);
  };

  return { lookup, customerVehicles, isNewVehicle, vehicleFields, setVehicleFields, setCustomerVehicles, setIsNewVehicle, reset };
}
