import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { User, login, logout, getCurrentUser, LoginRequest, RegisterRequest, register } from "@/lib/api";
import { switchAccountData } from "./account-data";

interface AuthState {
  user: User | null;
  isLoggedIn: boolean;
  isLoading: boolean;

  login: (credentials: LoginRequest) => Promise<void>;
  register: (credentials: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<boolean>;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      isLoggedIn: false,
      isLoading: false,

      login: async (credentials) => {
        set({ isLoading: true });
        try {
          const response = await login(credentials);
          switchAccountData(response.user.id, get().user?.id ?? null);
          set({
            user: response.user,
            isLoggedIn: true,
            isLoading: false,
          });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      register: async (credentials) => {
        set({ isLoading: true });
        try {
          await register(credentials);
          set({ isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      logout: async () => {
        set({ isLoading: true });
        try {
          await logout();
          switchAccountData(null, get().user?.id ?? null);
          set({
            user: null,
            isLoggedIn: false,
            isLoading: false,
          });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      checkAuth: async () => {
        try {
          const user = await getCurrentUser();
          if (user) {
            switchAccountData(user.id, get().user?.id ?? null);
            set({ user, isLoggedIn: true });
            return true;
          } else {
            switchAccountData(null, get().user?.id ?? null);
            set({ user: null, isLoggedIn: false });
            return false;
          }
        } catch {
          switchAccountData(null, get().user?.id ?? null);
          set({ user: null, isLoggedIn: false });
          return false;
        }
      },

      clearSession: () => {
        switchAccountData(null, get().user?.id ?? null);
        set({ user: null, isLoggedIn: false });
      },
    }),
    {
      name: "auth-storage",
      storage: createJSONStorage(() => ({
        getItem: (name) => { try { return localStorage.getItem(name); } catch { return null; } },
        setItem: (name, value) => { try { localStorage.setItem(name, value); } catch { /* 内存会话仍可使用 */ } },
        removeItem: (name) => { try { localStorage.removeItem(name); } catch { /* 内存会话仍会清除 */ } },
      })),
      partialize: (state) => ({
        user: state.user,
        isLoggedIn: state.isLoggedIn,
      }),
    }
  )
);
