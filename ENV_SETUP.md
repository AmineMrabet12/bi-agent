# .env File Setup Guide

## Common Issues and Solutions

### Issue 1: Spaces around `=` sign
**Wrong:**
```
OPENAI_API_KEY = "your-key-here"
```

**Correct:**
```
OPENAI_API_KEY=your-key-here
```

### Issue 2: Quotes around values
**Wrong:**
```
OPENAI_API_KEY="your-key-here"
```

**Correct:**
```
OPENAI_API_KEY=your-key-here
```

### Issue 3: File location
The `.env` file must be in the **root directory** of the project (same level as `requirements.txt`), not in the `backend/` folder.

### Issue 4: File not being read
Make sure:
1. The file is named exactly `.env` (with the dot at the beginning)
2. You're running the backend from the correct directory
3. `python-dotenv` is installed: `pip install python-dotenv`

## Correct .env File Format

Create a `.env` file in the root directory with:

```bash
OPENAI_API_KEY=your-actual-api-key-here
OPENAI_MODEL=gpt-4-turbo-preview
```

**Important Notes:**
- No spaces before or after the `=` sign
- No quotes around the values
- One variable per line
- No trailing spaces

## Verification

To verify your .env file is being read correctly, you can test it:

```python
from dotenv import load_dotenv
import os

load_dotenv()
api_key = os.getenv("OPENAI_API_KEY")
print(f"API Key loaded: {api_key[:10]}..." if api_key else "API Key NOT loaded!")
```

## Security Reminder

⚠️ **NEVER commit your .env file to git!** It's already in `.gitignore`, but make sure:
- Don't share your API key publicly
- Don't hardcode it in your Python files
- Keep it secure and private

