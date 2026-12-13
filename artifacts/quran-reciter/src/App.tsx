import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { AppShell } from '@/components/app-shell';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import Practice from '@/pages/practice';
import TrackPage from '@/pages/track';
import FoundationLevelPage from '@/pages/foundation-level';
import InsightsPage from '@/pages/insights';
import PracticePlanPage from '@/pages/practice-plan';
import AiReportsPage from '@/pages/ai-reports';
import LettersPage from '@/pages/letters';
import PageMode from '@/pages/page-mode';
import DrillsPage from '@/pages/drills';
import ChallengesPage from "@/pages/challenges";
import LessonsPage from "@/pages/lessons";
import DrillPage from '@/pages/drill';
import KhatmPage from '@/pages/khatm';
import AlphabetPage from '@/pages/alphabet';
import LetterPairPage from '@/pages/letter-pairs';
import ReadPage from '@/pages/read';
import ReviewPage from '@/pages/review';
import ReviewsPage from '@/pages/reviews';
import AccountPage from '@/pages/account';
import TeacherPage from '@/pages/teacher';
import TeacherRequestsPage from '@/pages/teacher-requests';
import MessagesPage from '@/pages/messages';
import LivePage from '@/pages/live';
import AchievementsPage from '@/pages/achievements';
import MeaningQuizPage from '@/pages/meaning-quiz';
import FlashPage from '@/pages/flash';
import { SyncRunner } from '@/lib/auth';
import {
  Redirect,
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient();

function Router() {
  return (
    // Keep a shared shell (sidebar, navbar) outside the boundary so it
    // survives a page crash.
    <AppShell>
      <SyncRunner />
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={Practice} />
          <Route path="/track" component={TrackPage} />
          <Route path="/track/meaning/:surah" component={MeaningQuizPage} />
          <Route path="/track/:track/:level" component={FoundationLevelPage} />
          <Route path="/insights" component={InsightsPage} />
          <Route path="/insights/plan/:id" component={PracticePlanPage} />
          <Route path="/ai-reports" component={AiReportsPage} />
          <Route path="/drills" component={DrillsPage} />
          <Route path="/challenges" component={ChallengesPage} />
          <Route path="/lessons" component={LessonsPage} />
          <Route path="/lessons/letters" component={LettersPage} />
          <Route path="/lessons/:id" component={LessonsPage} />
          <Route path="/drills/:id" component={DrillPage} />
          {/* Letters & Makharij moved into the lessons; old links keep their ?letter= */}
          <Route path="/letters">{() => <Redirect to={`/lessons/letters${window.location.search}`} replace />}</Route>
          <Route path="/page" component={PageMode} />
          <Route path="/khatm" component={KhatmPage} />
          <Route path="/alphabet" component={AlphabetPage} />
          <Route path="/alphabet/compare/:pair" component={LetterPairPage} />
          <Route path="/alphabet/:letter" component={AlphabetPage} />
          <Route path="/read" component={ReadPage} />
          <Route path="/reviews" component={ReviewsPage} />
          <Route path="/review/:id" component={ReviewPage} />
          <Route path="/account" component={AccountPage} />
          <Route path="/teacher" component={TeacherPage} />
          <Route path="/teacher/requests" component={TeacherRequestsPage} />
          <Route path="/live" component={LivePage} />
          <Route path="/achievements" component={AchievementsPage} />
          <Route path="/flash" component={FlashPage} />
          <Route path="/messages" component={MessagesPage} />
          <Route path="/messages/:userId" component={MessagesPage} />
          <Route component={NotFound} />
        </Switch>
      </RoutedErrorBoundary>
    </AppShell>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
