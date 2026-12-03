import { createRoot } from "react-dom/client";
import "@mantine/core/styles.css";
import "react-toastify/dist/ReactToastify.css";
import "./global/colors.scss";
import "./global/typography.scss";
import "./global/animations.scss";
import "./global/buttons.scss";
import "./global/inputs.scss";
import "./index.css";
import { MantineProvider } from "@mantine/core";
import { BrowserRouter } from "react-router-dom";
import { appTheme } from "./theme/mantine_theme";
import { ThemeProvider, useThemeContext } from "./store/theme_context";
import App from "./App";

function AppRoot() {
  const { colorScheme } = useThemeContext();

  return (
    <MantineProvider
      forceColorScheme={colorScheme}
      defaultColorScheme="dark"
      theme={appTheme}
    >
      <App />
    </MantineProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    <BrowserRouter>
      <AppRoot />
    </BrowserRouter>
  </ThemeProvider>,
);
