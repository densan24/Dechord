/**
 * The slice of the WXT `browser` global (and its `Browser` types) that
 * extension/lib/spotify.ts and extension/lib/rules.ts use, declared for this
 * package: they run here against the Android shell's shim
 * (spotify/nativeHost.ts), not WXT's generated types, which the desktop
 * package includes for its whole-lib compile. Only what those two modules
 * touch is declared; expand it only when their surface grows.
 */

declare namespace Browser {
  namespace cookies {
    interface Cookie {
      name: string;
      value: string;
      domain: string;
      hostOnly: boolean;
      path: string;
      secure: boolean;
      httpOnly: boolean;
      sameSite?: string;
      session: boolean;
      expirationDate?: number;
      storeId?: string;
    }
  }

  namespace declarativeNetRequest {
    type ResourceType = string;

    interface ModifyHeaderInfo {
      header: string;
      operation: string;
      value?: string;
    }

    interface Rule {
      id: number;
      priority?: number;
      condition: {
        urlFilter?: string;
        [key: string]: unknown;
      };
      action: {
        type: string;
        requestHeaders?: ModifyHeaderInfo[];
        responseHeaders?: ModifyHeaderInfo[];
      };
    }
  }
}

declare const browser: {
  cookies: {
    get(details: { url?: string; name?: string }): Promise<Browser.cookies.Cookie | null>;
  };
  storage: {
    local: {
      get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
  };
  declarativeNetRequest: {
    updateSessionRules(options: {
      removeRuleIds?: number[];
      addRules?: Browser.declarativeNetRequest.Rule[];
    }): Promise<void>;
    updateDynamicRules(options: {
      removeRuleIds?: number[];
      addRules?: Browser.declarativeNetRequest.Rule[];
    }): Promise<void>;
  };
};
