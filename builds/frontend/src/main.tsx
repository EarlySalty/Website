import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { queryRefetchInterval, queryRetryDelay, shouldRefetchOnFocus, shouldRetryQuery } from './api/refusal'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: (failureCount, error) => shouldRetryQuery(failureCount, error, 1),
      retryDelay: (attemptIndex, error) => queryRetryDelay(attemptIndex, error),
      refetchInterval: (query) => queryRefetchInterval(query.queryHash, query.state.status, query.state.error, query.state.errorUpdateCount),
      refetchOnWindowFocus: (query) => shouldRefetchOnFocus(query.state.error),
    },
  },
})

const routerBase = import.meta.env.MODE === 'ddl' ? '/' : '/builds/'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={routerBase}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>
)
