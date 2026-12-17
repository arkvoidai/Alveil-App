import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { PageTransition } from './components/motion/PageTransition';
import { Skeleton } from './components/ui/Skeleton';
import { ToastViewport } from './components/ui/Toast';

const Landing = lazy(() => import('./pages/Landing'));
const Workbench = lazy(() => import('./pages/App'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Terms = lazy(() => import('./pages/Terms'));
const Security = lazy(() => import('./pages/Security'));
const Help = lazy(() => import('./pages/Help'));
const Formats = lazy(() => import('./pages/Formats'));
const Limitations = lazy(() => import('./pages/Limitations'));
const Changelog = lazy(() => import('./pages/Changelog'));
const SignIn = lazy(() => import('./pages/SignIn'));
const NotFound = lazy(() => import('./pages/NotFound'));

function RouteFallback() {
  return (
    <div className="paper-canvas min-h-dvh px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-[1000px] space-y-4">
        <Skeleton className="h-5 w-36" rounded="pill" />
        <Skeleton className="h-14 w-3/4" rounded="card" />
        <Skeleton className="h-44 w-full" rounded="card" />
      </div>
    </div>
  );
}

function AnimatedRoutes() {
  const location = useLocation();

  return (
    <AnimatePresence mode="wait">
      <PageTransition key={location.pathname}>
        <Suspense fallback={<RouteFallback />}>
          <Routes location={location}>
            <Route path="/" element={<Landing />} />
            <Route path="/app" element={<Workbench />} />
            <Route path="/app/clean" element={<Workbench />} />
            <Route path="/app/compare" element={<Workbench />} />
            <Route path="/app/reconcile" element={<Workbench />} />
            <Route path="/app/results" element={<Workbench />} />
            <Route path="/app/export" element={<Workbench />} />
            <Route path="/app/recipes" element={<Workbench />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/security" element={<Security />} />
            <Route path="/help" element={<Help />} />
            <Route path="/formats" element={<Formats />} />
            <Route path="/limitations" element={<Limitations />} />
            <Route path="/changelog" element={<Changelog />} />
            <Route path="/sign-in" element={<SignIn />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </PageTransition>
    </AnimatePresence>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AnimatedRoutes />
      <ToastViewport />
    </BrowserRouter>
  );
}
