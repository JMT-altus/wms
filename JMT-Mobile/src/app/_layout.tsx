import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { SessionProvider, useSession } from '@/lib/session';

SplashScreen.preventAutoHideAsync();

/** Signed out: only the login screen. Signed in: the app's tabs. */
function RootNavigator() {
  const { employee } = useSession();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!employee}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="wms" />
        <Stack.Screen name="tasks" />
        <Stack.Screen name="kanban" />
        <Stack.Screen name="weekly-goals" />
        <Stack.Screen name="goals-performance" />
        <Stack.Screen name="task/[id]" />
        <Stack.Screen name="task-new" options={{ presentation: "modal" }} />
      </Stack.Protected>
      <Stack.Protected guard={!employee}>
        <Stack.Screen name="login" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <SessionProvider>
        <AnimatedSplashOverlay />
        <RootNavigator />
      </SessionProvider>
    </ThemeProvider>
  );
}
