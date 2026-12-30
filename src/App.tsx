import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Loading } from './components/ui';
import { useStore } from './state/store';
import { Board } from './views/Board';
import { ChangeDetail } from './views/ChangeDetail';
import { NotFound } from './views/NotFound';
import { Register } from './views/Register';

const ChangeForm = lazy(() => import('./views/ChangeForm'));
const Calendar = lazy(() => import('./views/Calendar'));
const Metrics = lazy(() => import('./views/Metrics'));
const Policy = lazy(() => import('./views/Policy'));

export function App() {
  const { load } = useStore();
  return (
    <Shell>
      {load.status === 'loading' ? (
        <Loading />
      ) : load.status === 'error' ? (
        <section className="page">
          <h1>The change calendar could not load</h1>
          <p role="alert">{load.message}</p>
          <p>
            This demo keeps its data in the browser's IndexedDB. Private browsing modes sometimes block it. Try a normal
            window, then reload.
          </p>
        </section>
      ) : (
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Board />} />
            <Route path="/changes" element={<Register />} />
            <Route path="/changes/new" element={<ChangeForm />} />
            <Route path="/changes/:id/edit" element={<ChangeForm />} />
            <Route path="/changes/:id" element={<ChangeDetail />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/metrics" element={<Metrics />} />
            <Route path="/policy" element={<Policy />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      )}
    </Shell>
  );
}
