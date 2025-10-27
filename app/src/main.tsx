import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import Home from './pages/Home';
import Courses from './pages/Courses';
import Phonics from './pages/Phonics';
import Grammar from './pages/Grammar';
import PublicSpeaking from './pages/PublicSpeaking';
import './index.css';

const router = createBrowserRouter([
  { path: '/', element: <App><Home/></App> },
  { path: '/main/courses', element: <App><Courses/></App> },
  { path: '/main/courses/phonics', element: <App><Phonics/></App> },
  { path: '/main/courses/grammar', element: <App><Grammar/></App> },
  { path: '/main/courses/public-speaking', element: <App><PublicSpeaking/></App> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
