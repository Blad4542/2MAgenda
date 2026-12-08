import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveOrder, type SaveOrderParams, type SaveOrderResult } from "@/utils/saveOrder";

type SaveOrderInput = Omit<SaveOrderParams, "supabase">;

interface UseSaveOrderReturn {
  saving: boolean;
  formError: string;
  setFormError: (msg: string) => void;
  save: (params: SaveOrderInput) => Promise<SaveOrderResult | null>;
  clearError: () => void;
}

export function useSaveOrder(supabase: SupabaseClient): UseSaveOrderReturn {
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const save = async (params: SaveOrderInput): Promise<SaveOrderResult | null> => {
    setSaving(true);
    setFormError("");
    try {
      const result = await saveOrder({ ...params, supabase });
      return result;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Error al guardar. Intenta de nuevo.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  return { saving, formError, setFormError, save, clearError: () => setFormError("") };
}
