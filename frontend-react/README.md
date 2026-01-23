# BI Agent Frontend - React + TypeScript

Modern, animated React frontend for the BI Agent application.

## Features

- 🎨 Modern UI with Framer Motion animations
- 📦 Single-page workflow interface
- 🔄 Real-time status updates
- 📊 Interactive Plotly dashboards
- 🎯 TypeScript for type safety
- ⚡ Vite for fast development

## Setup

1. Install dependencies:
```bash
npm install
```

2. Create `.env` file:
```bash
cp .env.example .env
```

3. Start development server:
```bash
npm run dev
```

The app will be available at `http://localhost:3000`

## Build

```bash
npm run build
```

## Project Structure

```
src/
├── components/       # React components
│   ├── WorkflowBox.tsx
│   ├── Modal.tsx
│   ├── UploadModal.tsx
│   ├── ModelingModal.tsx
│   ├── CleaningModal.tsx
│   └── DashboardView.tsx
├── services/         # API services
│   └── api.ts
├── store/           # State management
│   └── useStore.ts
├── App.tsx          # Main app component
└── main.tsx         # Entry point
```

## Tech Stack

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Framer Motion
- Zustand (state management)
- React Plotly.js
- Axios
- React Hot Toast

