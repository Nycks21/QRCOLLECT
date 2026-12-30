import os
import sys
import tempfile
import unittest
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite://"
test_root = tempfile.TemporaryDirectory()
os.environ["STORAGE_ROOT"] = str(Path(test_root.name) / "storage")
os.environ["RECYCLE_ROOT"] = str(Path(test_root.name) / "recycle")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import main
from app.database import Base
from app.models import Administrator
from app.security import ADMIN_PASSWORD


class AdminAuthDatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            f"sqlite:///{Path(test_root.name) / 'admin-auth-test.db'}",
            connect_args={"check_same_thread": False},
        )
        cls.session_factory = sessionmaker(bind=cls.engine)

        def override_get_db():
            db = cls.session_factory()
            try:
                yield db
            finally:
                db.close()

        main.app.dependency_overrides[main.get_db] = override_get_db

    @classmethod
    def tearDownClass(cls):
        main.app.dependency_overrides.clear()
        cls.engine.dispose()
        test_root.cleanup()

    def setUp(self):
        Base.metadata.drop_all(self.engine)
        Base.metadata.create_all(self.engine)
        main.ensure_admin_seed(self.engine)
        self.client = TestClient(main.app)

    def test_seed_creates_hashed_admin_and_login_uses_database(self):
        with self.session_factory() as db:
            admin = db.query(Administrator).filter(Administrator.LOGIN == "admin").first()
            self.assertIsNotNone(admin)
            self.assertTrue(admin.ACTIF)
            self.assertTrue(admin.MOT_DE_PASSE_HASH.startswith("pbkdf2_sha256$"))
            self.assertNotEqual(admin.MOT_DE_PASSE_HASH, ADMIN_PASSWORD)

        wrong = self.client.post("/api/admin/login", json={"password": "wrong-password"})
        self.assertEqual(wrong.status_code, 401)

        ok = self.client.post("/api/admin/login", json={"password": ADMIN_PASSWORD})
        self.assertEqual(ok.status_code, 200)
        self.assertIn("token", ok.json())

    def test_change_admin_password_updates_database_hash(self):
        unauth = self.client.put(
            "/api/admin/password",
            json={"current_password": ADMIN_PASSWORD, "new_password": "new-secret-99"},
        )
        self.assertEqual(unauth.status_code, 401)

        login_res = self.client.post("/api/admin/login", json={"password": ADMIN_PASSWORD})
        token = login_res.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        too_short = self.client.put(
            "/api/admin/password",
            headers=headers,
            json={"current_password": ADMIN_PASSWORD, "new_password": "123"},
        )
        self.assertEqual(too_short.status_code, 400)

        wrong_current = self.client.put(
            "/api/admin/password",
            headers=headers,
            json={"current_password": "not-the-password", "new_password": "new-secret-99"},
        )
        self.assertEqual(wrong_current.status_code, 401)

        changed = self.client.put(
            "/api/admin/password",
            headers=headers,
            json={"current_password": ADMIN_PASSWORD, "new_password": "new-secret-99"},
        )
        self.assertEqual(changed.status_code, 200)

        old_login = self.client.post("/api/admin/login", json={"password": ADMIN_PASSWORD})
        self.assertEqual(old_login.status_code, 401)

        new_login = self.client.post("/api/admin/login", json={"password": "new-secret-99"})
        self.assertEqual(new_login.status_code, 200)

    def test_empty_admin_table_invalidates_token_and_reseeds_on_login(self):
        login_res = self.client.post("/api/admin/login", json={"password": ADMIN_PASSWORD})
        self.assertEqual(login_res.status_code, 200)
        token = login_res.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        dash_ok = self.client.get("/api/admin/dashboard", headers=headers)
        self.assertEqual(dash_ok.status_code, 200)

        # Supprime tous les administrateurs en base
        with self.session_factory() as db:
            db.query(Administrator).delete()
            db.commit()

        # L'ancien token doit être refusé immédiatement
        dash_rejected = self.client.get("/api/admin/dashboard", headers=headers)
        self.assertEqual(dash_rejected.status_code, 401)

        # Une nouvelle connexion doit ré-initialiser depuis security.py
        relogin = self.client.post("/api/admin/login", json={"password": ADMIN_PASSWORD})
        self.assertEqual(relogin.status_code, 200)
        with self.session_factory() as db:
            admin = db.query(Administrator).filter(Administrator.LOGIN == "admin").first()
            self.assertIsNotNone(admin)


if __name__ == "__main__":
    unittest.main()
