import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Check, X } from "lucide-react";
import { request } from "./api";
import { IconButton } from "./ui";
import type { Preferences, Profile, SendPolicy, Startup } from "./types";

export const emptyPreferences: Preferences = {
  target_roles: [],
  sectors: [],
  locations: [],
  outreach_goal: "",
};
interface Wizard {
  profile?: Profile;
  filename?: string;
  preferences: Preferences;
}
interface AppValue {
  profileId: string | null;
  profile?: Profile;
  profileLoading: boolean;
  profileError: unknown;
  refreshProfile: () => void;
  catalog: Startup[];
  policy?: SendPolicy;
  activate: (profile: Profile) => void;
  clearProfile: () => void;
  openDemo: (founderId?: string) => Promise<void>;
  demoBusy: boolean;
  wizard: Wizard;
  setWizard: (wizard: Wizard) => void;
  notify: (message: string) => void;
  refresh: () => Promise<void>;
  reducedMotion: boolean;
  setReducedMotion: (value: boolean) => void;
  reducedTransparency: boolean;
  setReducedTransparency: (value: boolean) => void;
}
const Context = createContext<AppValue | null>(null);
export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error("App provider missing");
  return value;
}
function readWizard(): Wizard {
  try {
    return (
      JSON.parse(sessionStorage.getItem("proofr.wizard") || "null") || {
        preferences: emptyPreferences,
      }
    );
  } catch {
    return { preferences: emptyPreferences };
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [profileId, setProfileId] = useState(
    localStorage.getItem("proofr.active"),
  );
  const [wizard, updateWizard] = useState<Wizard>(readWizard);
  const [demoBusy, setDemoBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [reducedMotion, setMotion] = useState(
    localStorage.getItem("proofr.reduceMotion") === "true",
  );
  const [reducedTransparency, setTransparency] = useState(
    localStorage.getItem("proofr.reduceTransparency") === "true",
  );
  const profileQuery = useQuery({
    queryKey: ["profile", profileId],
    queryFn: () => request<Profile>(`/api/profiles/${profileId}`),
    enabled: !!profileId,
    retry: false,
  });
  const catalogQuery = useQuery({
    queryKey: ["catalog"],
    queryFn: () =>
      request<{ items: Startup[] }>("/api/startups?limit=100", {
        public: true,
      }),
    staleTime: Infinity,
  });
  const policyQuery = useQuery({
    queryKey: ["policy"],
    queryFn: () => request<SendPolicy>("/api/send-policy"),
  });
  const notify = useCallback((message: string) => setToast(message), []);
  useEffect(() => {
    if (toast) {
      const timeout = setTimeout(() => setToast(""), 4500);
      return () => clearTimeout(timeout);
    }
  }, [toast]);
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(reducedMotion);
    localStorage.setItem("proofr.reduceMotion", String(reducedMotion));
  }, [reducedMotion]);
  useEffect(() => {
    document.documentElement.dataset.reduceTransparency =
      String(reducedTransparency);
    localStorage.setItem(
      "proofr.reduceTransparency",
      String(reducedTransparency),
    );
  }, [reducedTransparency]);
  const setWizard = (value: Wizard) => {
    updateWizard(value);
    sessionStorage.setItem("proofr.wizard", JSON.stringify(value));
  };
  const activate = (value: Profile) => {
    setProfileId(value.id);
    localStorage.setItem("proofr.active", value.id);
    localStorage.setItem(
      value.illustrative ? "proofr.demo" : "proofr.personal",
      value.id,
    );
    queryClient.setQueryData(["profile", value.id], value);
  };
  const clearProfile = () => {
    if (profileId === localStorage.getItem("proofr.personal"))
      localStorage.removeItem("proofr.personal");
    if (profileId === localStorage.getItem("proofr.demo"))
      localStorage.removeItem("proofr.demo");
    localStorage.removeItem("proofr.active");
    setProfileId(null);
    setWizard({ preferences: emptyPreferences });
    queryClient.removeQueries({ queryKey: ["profile", profileId] });
  };
  const openDemo = async (founderId?: string) => {
    setDemoBusy(true);
    try {
      const id = localStorage.getItem("proofr.demo");
      let value: Profile | undefined;
      if (id) {
        try {
          value = await request<Profile>(`/api/profiles/${id}`);
        } catch {
          /* A previously deleted sample can be recreated. */
        }
      }
      value ||= await request<Profile>("/api/demo/profile", { method: "POST" });
      activate(value);
      navigate(
        `/discover${founderId ? `?founder=${encodeURIComponent(founderId)}` : ""}`,
      );
    } finally {
      setDemoBusy(false);
    }
  };
  const refresh = async () => {
    await queryClient.invalidateQueries({
      predicate: (query) =>
        query.queryKey[0] !== "catalog" && query.queryKey[0] !== "preview",
    });
  };
  return (
    <Context.Provider
      value={{
        profileId,
        profile: profileQuery.data,
        profileLoading: profileQuery.isLoading,
        profileError: profileQuery.error,
        refreshProfile: () => {
          void profileQuery.refetch();
        },
        catalog: catalogQuery.data?.items || [],
        policy: policyQuery.data,
        activate,
        clearProfile,
        openDemo,
        demoBusy,
        wizard,
        setWizard,
        notify,
        refresh,
        reducedMotion,
        setReducedMotion: setMotion,
        reducedTransparency,
        setReducedTransparency: setTransparency,
      }}
    >
      {children}
      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toast && (
          <div className="toast">
            <Check size={16} aria-hidden="true" />
            <span>{toast}</span>
            <IconButton
              label="Dismiss notification"
              onClick={() => setToast("")}
            >
              <X size={14} />
            </IconButton>
          </div>
        )}
      </div>
    </Context.Provider>
  );
}
