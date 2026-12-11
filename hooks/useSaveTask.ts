import { useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { saveTask, type SaveTaskParams, type SaveTaskResult } from "@/utils/saveTask";

type SaveTaskInput = Omit<SaveTaskParams, "supabase">;

interface UseSaveTaskReturn {
  saving: boolean;
  formError: string;
  setFormError: (msg: string) => void;
  save: (params: SaveTaskInput) => Promise<SaveTaskResult | null>;
  clearError: () => void;
}

export function useSaveTask(supabase: SupabaseClient): UseSaveTaskReturn {
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const savingRef = useRef(false);

  const save = async (params: SaveTaskInput): Promise<SaveTaskResult | null> => {
    if (savingRef.current) return null;
    savingRef.current = true;
    setSaving(true);
    setFormError("");
    try {
      const result = await saveTask({ ...params, supabase });
      return result;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Error al guardar. Intenta de nuevo.");
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return { saving, formError, setFormError, save, clearError: () => setFormError("") };
}
