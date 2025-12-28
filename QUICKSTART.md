# Quick Start Guide

## 🚀 Get Started in 5 Minutes

### 1. Create Environment (Optional but Recommended)

**Using Conda:**
```bash
conda create -n bi-agent python=3.10 -y
conda activate bi-agent
```

**Using venv:**
```bash
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
```

### 2. Install Dependencies
```bash
pip install -r requirements.txt
```

### 3. Set Your OpenAI API Key
Create a `.env` file:
```bash
echo "OPENAI_API_KEY=your-key-here" > .env
```

### 4. Start Backend
```bash
./start_backend.sh
# Wait for: "Application startup complete"
```

### 5. Start Frontend (New Terminal)
```bash
./start_frontend.sh
# Browser opens automatically at http://localhost:8501
```

### 6. Use the Application

1. **Upload Data**: Go to "Data Upload" → Upload CSV/Excel file
2. **Clean Data**: Go to "Data Cleaning" → Click "Analyze Data" → Review and approve cleaning operations
3. **Generate Dashboard**: Go to "Dashboard" → Click "Generate Dashboard"
4. **Export**: Go to "Export" → Download dashboard or cleaned data

## 📊 Example Workflow

1. Upload a CSV file with sales data
2. BI Agent analyzes and suggests:
   - Remove duplicates
   - Fill missing values
   - Normalize column names
3. Approve cleaning operations
4. BI Agent generates:
   - Bar charts by category
   - Time series trends
   - Distribution histograms
   - Correlation heatmaps
5. Export dashboard as JSON or cleaned data as CSV

## 🔧 Troubleshooting

- **Backend not starting**: Check if port 8000 is available
- **Frontend not connecting**: Ensure backend is running first
- **OpenAI errors**: Verify API key and check your OpenAI account credits

