"use client";

import { ChakraProvider, extendTheme } from "@chakra-ui/react";
import type { ReactNode } from "react";

const theme = extendTheme({
  fonts: {
    body: "'Segoe UI', Roboto, Arial, sans-serif",
    heading: "'Segoe UI', Roboto, Arial, sans-serif",
  },
  colors: {
    brand: {
      50: "#eff6ff",
      100: "#dbeafe",
      500: "#2563eb",
      600: "#1d4ed8",
      700: "#1e40af",
    },
  },
});

export function Providers({ children }: { children: ReactNode }) {
  return <ChakraProvider theme={theme}>{children}</ChakraProvider>;
}
