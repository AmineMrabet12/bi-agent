# React Frontend Setup Guide

This guide will help you set up and run the new React + TypeScript frontend for the BI Agent application.

## Prerequisites

- Node.js 18+ and npm (or yarn/pnpm)
- Backend API running on `http://localhost:8000`

## Quick Start

1. **Navigate to the frontend directory:**
```bash
cd frontend-react
```

2. **Install dependencies:**
```bash
npm install
```

3. **Create environment file:**
```bash
cp .env.example .env
```

Edit `.env` and ensure the API URL is correct:
```
VITE_API_URL=http://localhost:8000
```

4. **Start the development server:**
```bash
npm run dev
```

The frontend will be available at `http://localhost:3000`

## Project Structure

```
frontend-react/
├── src/
│   ├── components/          # React components
│   │   ├── WorkflowBox.tsx  # Individual step box
│   │   ├── Modal.tsx        # Reusable modal component
│   │   ├── UploadModal.tsx  # Data upload modal
│   │   ├── ModelingModal.tsx # Table joining modal
│   │   ├── CleaningModal.tsx # Data cleaning modal
│   │   ├── DashboardView.tsx # Dashboard display
│   │   └── Workflow.tsx     # Main workflow component
│   ├── services/
│   │   └── api.ts           # API service layer
│   ├── store/
│   │   └── useStore.ts      # Zustand state management
│   ├── App.tsx              # Main app component
│   └── main.tsx             # Entry point
├── package.json
├── vite.config.ts
├── tsconfig.json
└── tailwind.config.js
```

## Features

### 🎨 Modern UI
- Beautiful gradient backgrounds
- Smooth animations with Framer Motion
- Responsive design
- Interactive workflow boxes

### 📦 Single-Page Workflow
- Visual pipeline with 4 steps:
  1. **Data Upload** - Upload CSV/Excel or connect to SQL database
  2. **Data Modeling** - Join multiple tables (if applicable)
  3. **Data Cleaning** - Analyze and clean data
  4. **Dashboard** - Generate and view visualizations

### 🔄 Real-Time Updates
- Step status indicators (pending, in_progress, completed, error)
- Success badges on completed steps
- Loading states during operations

### 📊 Interactive Dashboards
- Plotly.js visualizations
- Export functionality
- Code preview

## Development

### Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run preview` - Preview production build
- `npm run lint` - Run ESLint

### State Management

The app uses Zustand for state management. The main store (`useStore`) manages:
- Session ID
- Pipeline steps status
- Current step
- Multi-table configuration
- Dashboard data

### API Integration

All API calls are centralized in `src/services/api.ts`. The service uses Axios and connects to the FastAPI backend.

## Building for Production

```bash
npm run build
```

The built files will be in the `dist/` directory. You can serve them with any static file server.

## Troubleshooting

### CORS Issues
Make sure the backend CORS middleware is configured to allow requests from `http://localhost:3000`.

### API Connection Errors
- Verify the backend is running on port 8000
- Check the `VITE_API_URL` in `.env`
- Check browser console for detailed error messages

### Module Not Found Errors
Run `npm install` again to ensure all dependencies are installed.

## Migration from Streamlit

The React frontend replaces the Streamlit frontend (`frontend/app.py`). The backend API remains unchanged, so you can:
- Keep using the Streamlit frontend by running `start_frontend.sh`
- Switch to React by running `start_react_frontend.sh`
- Both can run simultaneously on different ports

## Next Steps

1. Start the backend: `./start_backend.sh`
2. Start the React frontend: `cd frontend-react && npm run dev`
3. Open `http://localhost:3000` in your browser
4. Follow the workflow steps to upload data and generate dashboards

