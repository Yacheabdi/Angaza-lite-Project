# Angaza Lite
React + JavaScript frontend, Node/Express + Socket.IO backend, and one small Python service for face
detection and embeddings.
## Run locally
```bash
./start.sh
```
Then open `http://localhost:5173`.
- Web: `http://localhost:5173`
- API: `http://localhost:3000`
- AI docs: `http://localhost:8001/docs`
## Manual start
```bash
(cd server && npm install && npm run dev)
uv venv ai/.venv && uv pip install --python ai/.venv/bin/python -r ai/requirements.txt
ai/.venv/bin/python -m uvicorn main:app --reload --port 8001 --app-dir ai
(cd web && npm install && npm run dev)
```
The Python service works without the InsightFace model installed: enrollment still saves samples, and
detection returns an empty list with `available: false`.
## Demo tips
- Add a camera with source `webcam:0` in Settings.
- Use Live View to sample frames at 4 fps and watch SVG boxes arrive over Socket.IO.
- Enroll 2–3 clear face images to make matching work.
- Draw a zone in Zones to restrict where alerts fire.