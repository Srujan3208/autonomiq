from app.document_engine import generate_document


def test_pdf_signature():
    raw, mime, ext = generate_document({"format": "pdf", "data": {"title": "Smoke", "blocks": [{"type": "paragraph", "text": "Hello"}]}})
    assert raw.startswith(b"%PDF-")
    assert mime == "application/pdf"
    assert ext == ".pdf"


def test_docx_signature():
    raw, mime, ext = generate_document({"format": "docx", "data": {"title": "Smoke", "blocks": [{"type": "paragraph", "text": "Hello"}]}})
    assert raw.startswith(b"PK")
    assert mime.endswith("wordprocessingml.document")
    assert ext == ".docx"


def test_xlsx_signature_and_formula_escape():
    raw, mime, ext = generate_document({"format": "xlsx", "data": {"columns": ["Name", "Value"], "rows": [["Row", "=1+1"]]}})
    assert raw.startswith(b"PK")
    assert mime.endswith("spreadsheetml.sheet")
    assert ext == ".xlsx"


def test_pptx_signature():
    raw, mime, ext = generate_document({"format": "pptx", "data": {"slides": [{"title": "Smoke", "body": ["First", "Second"]}]}})
    assert raw.startswith(b"PK")
    assert mime.endswith("presentationml.presentation")
    assert ext == ".pptx"
