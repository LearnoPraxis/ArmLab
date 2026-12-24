import copy
from contextlib import closing
import http.client
import importlib.util
import json
import math
from pathlib import Path
import shutil
import socket
import sqlite3
import sys
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock


SOURCE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('armlab_server_under_test', SOURCE / 'server.py')
server = importlib.util.module_from_spec(spec)
exec(compile((SOURCE / 'server.py').read_bytes(), str(SOURCE / 'server.py'), 'exec'), server.__dict__)


class QuietHandler(server.Handler):
    def log_message(self, *args):
        pass


class ServerRegressionTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='armlab-regression-')
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name) / 'ArmLab'
        self.root.mkdir()
        for name in [*(name + '.json' for name in server.FILES), 'coding.json', 'diagnosis.json',
                     'server.py', 'index.html', 'style.css']:
            shutil.copyfile(SOURCE / name, self.root / name)
        (self.root / 'runtime').mkdir()
        shutil.copyfile(SOURCE / 'runtime' / 'pyodide.js', self.root / 'runtime' / 'pyodide.js')
        self.patch(server, 'ROOT', self.root)
        self.patch(server, 'DB', self.root / '.local' / 'progress.sqlite3')
        self.patch(server, 'LOCK', threading.Lock())
        self.dns = mock.Mock(side_effect=AssertionError('External DNS is disabled'))
        self.patch(server, 'socket', mock.Mock(getaddrinfo=self.dns))
        self.opener = self.patch(server.urllib.request, 'build_opener',
                                 mock.Mock(side_effect=AssertionError('External HTTP is disabled')))
        self.initialize_storage()
        self.httpd = None
        self.addCleanup(self.stop_http)
        self.start_http()
        status, _, bootstrap = self.request('GET', '/api/bootstrap')
        self.assertEqual(status, 200)
        self.token = bootstrap['token']

    def patch(self, obj, name, value):
        patcher = mock.patch.object(obj, name, value)
        result = patcher.start()
        self.addCleanup(patcher.stop)
        return result

    def initialize_storage(self):
        fake_httpd = mock.Mock()
        fake_httpd.serve_forever.side_effect = KeyboardInterrupt
        with mock.patch.object(sys, 'argv', ['server.py', '--port', '0', '--no-browser']), \
                mock.patch.object(server, 'ThreadingHTTPServer', return_value=fake_httpd), \
                mock.patch('builtins.print'), mock.patch.object(server.webbrowser, 'open') as browser:
            server.main()
        fake_httpd.serve_forever.assert_called_once_with()
        fake_httpd.server_close.assert_called_once_with()
        browser.assert_not_called()

    def start_http(self):
        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler)
        self.thread = threading.Thread(target=self.httpd.serve_forever,
                                       kwargs={'poll_interval': 0.01}, daemon=True)
        self.thread.start()

    def stop_http(self):
        if self.httpd is not None:
            self.httpd.shutdown()
            self.thread.join(timeout=5)
            self.httpd.server_close()
            self.httpd = None
            self.assertFalse(self.thread.is_alive())

    def request(self, method, path, body=None, *, headers=None, token=True, raw=None):
        request_headers = {'Host': f'127.0.0.1:{self.httpd.server_port}'}
        if method == 'POST':
            request_headers['Content-Type'] = 'application/json'
            if token:
                request_headers['X-ArmLab-Token'] = self.token
        request_headers.update(headers or {})
        payload = raw if raw is not None else (json.dumps(body).encode('utf-8') if body is not None else None)
        if isinstance(payload, str):
            payload = payload.encode('utf-8')
        connection = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port, timeout=5)
        try:
            connection.request(method, path, body=payload, headers=request_headers)
            response = connection.getresponse()
            content = response.read()
            response_headers = dict(response.getheaders())
            if content and response_headers.get('Content-Type', '').startswith('application/json'):
                content = json.loads(content)
            return response.status, response_headers, content
        finally:
            connection.close()

    def post(self, path, body, status=200, **kwargs):
        actual, _, data = self.request('POST', path, body, **kwargs)
        self.assertEqual(actual, status, data)
        if status >= 400:
            self.assertIsInstance(data.get('error'), str)
            self.assertTrue(data['error'])
        return data

    def empty_state(self):
        return copy.deepcopy(server.EMPTY)

    def attempt(self, identifier='attempt-1', **changes):
        return {'id': identifier, 'qid': 'math01', 'correct': True,
                'hinted': False, 'revealed': False, 'time': '2026-12-21T10:00:00Z',
                'due': '2026-12-22T10:00:00+00:00', **changes}

    def full_state(self):
        state = self.empty_state()
        state['attempts'] = [self.attempt()]
        for section, key, value in [('notes', 'math01', '中文笔记'), ('code', 'code01', 'print(1)'),
                                    ('bookmarks', 'math01', True), ('labs', 'lab01', False),
                                    ('lessons', 'lesson-math-0', True), ('suspended', 'math01', False),
                                    ('diagnosis', 'diag01', {'cause': 1, 'check': 2, 'ok': True}),
                                    ('recall', 'lesson-math-0', [0, 2]),
                                    ('lablogs', 'lab-0', [{'at': '2026-12-24T10:00:00Z', 'tag': 'ψ=0° α=0° β=0°',
                                                           'vals': [['末端 X / mm', '580.0'], ['距目标 / mm', '0.0']]}]),
                                    ('cards', 'case-math-0', {'known': True, 'due': 1766500000000, 'streak': 1}),
                                    ('rubric', 'project-0', [0, 2]),
                                    ('projects', 'project01', [0, 2]), ('settings', 'minutes', 30)]:
            state[section][key] = {'value': value, 'ts': 100}
        return state

    def question(self, identifier='custom-test', **changes):
        return {'id': identifier, 'module': 'math', 'level': 1, 'tag': '测试',
                'q': '1 + 1 等于多少？', 'hint': '相加', 'why': '1 + 1 = 2',
                'answer': 2, **changes}

    def custom(self):
        return self.post('/api/custom', {})['questions']

    def assert_rejected_state(self, state, **kwargs):
        before = server.get_state()
        self.post('/api/save', {'state': state}, status=400, **kwargs)
        self.assertEqual(server.get_state(), before)

    def assert_rejected_questions(self, rows):
        before = self.custom()
        self.post('/api/questions', {'questions': rows}, status=400)
        self.assertEqual(self.custom(), before)
        self.assertFalse((self.root / '.local' / 'custom.tmp').exists())

    def test_sqlite_initial_state(self):
        self.assertTrue(server.DB.is_relative_to(self.root))
        self.assertNotEqual(server.ROOT, SOURCE)
        self.assertTrue(server.DB.is_file())
        self.assertEqual(server.get_state(), (self.empty_state(), 0))
        self.initialize_storage()
        with closing(sqlite3.connect(server.DB)) as connection:
            rows = connection.execute('SELECT id, data, revision FROM state').fetchall()
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0][0], json.loads(rows[0][1]), rows[0][2]),
                         (1, self.empty_state(), 0))

    def test_save_reload_and_export(self):
        state = self.full_state()
        saved = self.post('/api/save', {'state': state})
        self.assertEqual(saved, {'state': state, 'revision': 1})
        with closing(sqlite3.connect(server.DB)) as connection:
            data, revision = connection.execute('SELECT data, revision FROM state WHERE id=1').fetchone()
        self.assertEqual((json.loads(data), revision), (state, 1))
        self.stop_http()
        self.initialize_storage()
        self.start_http()
        status, _, bootstrap = self.request('GET', '/api/bootstrap')
        self.assertEqual(status, 200)
        self.assertEqual((bootstrap['state'], bootstrap['revision']), (state, 1))
        status, _, exported = self.request('GET', '/api/export')
        self.assertEqual(status, 200)
        self.assertEqual(exported, {'app': 'ArmLab', 'version': 1, 'state': state})

    def test_attempts_deduplicate_within_one_save(self):
        state = self.empty_state()
        first = self.attempt()
        second = self.attempt('attempt-2', time='2026-12-21T09:00:00Z')
        state['attempts'] = [first, self.attempt(correct=False), second, second]
        saved = self.post('/api/save', {'state': state})
        self.assertEqual(saved['state']['attempts'], [second, first])

    def test_attempts_deduplicate_across_saves_by_id_not_question(self):
        state = self.empty_state()
        first = self.attempt()
        state['attempts'] = [first]
        self.post('/api/save', {'state': state})
        second = self.attempt('attempt-2')
        state['attempts'] = [self.attempt(correct=False), second]
        saved = self.post('/api/save', {'state': state})
        self.assertEqual(saved['state']['attempts'], [first, second])
        self.assertEqual(saved['revision'], 2)
        saved = self.post('/api/save', {'state': state})
        self.assertEqual(saved['state']['attempts'], [first, second])

    def test_notes_merge_by_timestamp(self):
        state = self.empty_state()
        state['notes'] = {'math01': {'value': '原笔记', 'ts': 100}}
        self.post('/api/save', {'state': state})
        for timestamp, value, expected in [(99, '旧笔记', '原笔记'), (100, '冲突', '原笔记'),
                                           (101, '新笔记', '新笔记')]:
            with self.subTest(timestamp=timestamp):
                state['notes'] = {'math01': {'value': value, 'ts': timestamp},
                                  'math02': {'value': '另一笔记', 'ts': 1}}
                merged = self.post('/api/save', {'state': state})['state']['notes']
                self.assertEqual(merged['math01']['value'], expected)
                self.assertEqual(merged['math01']['ts'], max(100, timestamp))
                self.assertEqual(merged['math02'], {'value': '另一笔记', 'ts': 1})
        saved = self.post('/api/save', {'state': self.empty_state()})
        self.assertEqual(saved['state']['notes'], merged)

    def test_builtin_learning_support(self):
        _, _, data = self.request('GET', '/api/bootstrap')
        topics = set()
        for q in data['questions'] + data['coding']:
            with self.subTest(question=q['id']):
                self.assertIn(q['lesson'], range(3))
                hints = [q[key].strip() for key in ('cue', 'hint', 'step')]
                self.assertEqual(len(set(hints)), 3)
                self.assertTrue(all(hints))
                self.assertTrue(q['check'].strip())
                if 'answer' in q:
                    topics.add((q['module'], q['lesson']))
                    if 'choices' not in q:
                        self.assertTrue(q['unit'].strip())
                        self.assertEqual(q['answer'], round(q['answer'], q['digits']))
        self.assertEqual(len(topics), 24)
        for q in data['coding']:
            self.assertIn((q['module'], q['lesson']), topics)

    def test_bootstrap_200_question_schema(self):
        status, headers, data = self.request('GET', '/api/bootstrap')
        self.assertEqual(status, 200)
        self.assertEqual(headers['Cache-Control'], 'no-store')
        self.assertIsInstance(data['token'], str)
        self.assertTrue(data['token'])
        questions = data['questions']
        self.assertIsInstance(questions, list)
        self.assertEqual(len(questions), 200)
        ids = set()
        modules = {'math', 'python', 'geometry', 'robot', 'imu', 'learning', 'experiment', 'paper'}
        for question in questions:
            with self.subTest(question=question.get('id')):
                self.assertIsInstance(question, dict)
                identifier = question['id']
                self.assertRegex(identifier, r'^[A-Za-z0-9_-]{1,180}$')
                self.assertNotIn(identifier, ids)
                ids.add(identifier)
                self.assertIn(question['module'], modules)
                self.assertIs(type(question['level']), int)
                self.assertIn(question['level'], (1, 2, 3))
                for field in ['q', 'tag', 'hint', 'why']:
                    self.assertIsInstance(question[field], str)
                    self.assertTrue(question[field].strip())
                if 'code' in question:
                    self.assertIsInstance(question['code'], str)
                if 'choices' in question:
                    self.assertIsInstance(question['choices'], list)
                    self.assertTrue(2 <= len(question['choices']) <= 6)
                    self.assertTrue(all(isinstance(choice, str) and choice.strip()
                                        for choice in question['choices']))
                    self.assertIs(type(question['answer']), int)
                    self.assertTrue(0 <= question['answer'] < len(question['choices']))
                else:
                    self.assertIn(type(question['answer']), (int, float))
                    self.assertTrue(math.isfinite(question['answer']))
                    tolerance = question.get('tol', 0.0001)
                    self.assertIn(type(tolerance), (int, float))
                    self.assertTrue(math.isfinite(tolerance) and tolerance >= 0)
        self.assertEqual({question['module'] for question in questions}, modules)

    def test_coding_schema_without_fixed_count(self):
        _, _, data = self.request('GET', '/api/bootstrap')
        self.assertIsInstance(data['coding'], list)
        self.assertTrue(data['coding'])
        ids = set()
        for question in data['coding']:
            with self.subTest(question=question.get('id')):
                self.assertRegex(question['id'], r'^[A-Za-z0-9_-]{1,180}$')
                self.assertNotIn(question['id'], ids)
                ids.add(question['id'])
                for field in ['title', 'q', 'starter', 'solution', 'hint', 'why']:
                    self.assertIsInstance(question[field], str)
                    self.assertTrue(question[field].strip())
                self.assertIsInstance(question['tests'], list)
                self.assertTrue(question['tests'])
                for case in question['tests']:
                    self.assertIsInstance(case, dict)
                    self.assertIsInstance(case['args'], list)
                    self.assertIn('expected', case)

    def protected_routes(self):
        return [('/api/save', {'state': self.full_state()}), ('/api/custom', {}),
                ('/api/questions', {'questions': [self.question()]}),
                ('/api/ai', {'endpoint': 'https://public.example.test/chat/completions',
                             'key': 'test-only', 'model': 'test', 'prompt': 'test'})]

    def test_missing_and_wrong_token_rejected(self):
        for path, body in self.protected_routes():
            for headers in [{}, {'X-ArmLab-Token': 'incorrect'}]:
                with self.subTest(path=path, headers=headers):
                    self.post(path, body, status=403, token=False, headers=headers)
        self.assertEqual(server.get_state(), (self.empty_state(), 0))
        self.assertFalse((self.root / '.local' / 'custom.json').exists())
        self.dns.assert_not_called()
        self.opener.assert_not_called()

    def test_external_origin_rejected(self):
        for path, body in self.protected_routes():
            for origin in ['https://evil.example', 'http://localhost:1', 'null',
                           f'http://127.0.0.1:{self.httpd.server_port}.evil.example']:
                with self.subTest(path=path, origin=origin):
                    self.post(path, body, status=403, headers={'Origin': origin})
        self.assertEqual(server.get_state(), (self.empty_state(), 0))
        self.assertFalse((self.root / '.local' / 'custom.json').exists())
        self.dns.assert_not_called()
        self.opener.assert_not_called()

    def test_external_host_rejected_for_get_head_post(self):
        for host in ['evil.example', 'localhost.evil.example', '127.0.0.1:1', '']:
            for method, path, body in [('GET', '/api/bootstrap', None), ('GET', '/api/export', None),
                                       ('GET', '/', None), ('HEAD', '/', None),
                                       ('POST', '/api/save', {'state': self.full_state()})]:
                with self.subTest(host=host, method=method, path=path):
                    status, _, _ = self.request(method, path, body, headers={'Host': host})
                    self.assertEqual(status, 403)
        self.assertEqual(server.get_state(), (self.empty_state(), 0))

    def test_local_hosts_and_origins_accepted(self):
        for host in ['localhost', '127.0.0.1']:
            for origin in ['localhost', '127.0.0.1']:
                with self.subTest(host=host, origin=origin):
                    self.post('/api/save', {'state': self.empty_state()}, headers={
                        'Host': f'{host}:{self.httpd.server_port}',
                        'Origin': f'http://{origin}:{self.httpd.server_port}'})

    def test_nonfinite_timestamp_json_rejected(self):
        state = self.empty_state()
        state['notes']['math01'] = {'value': 'test', 'ts': 'TIMESTAMP'}
        template = json.dumps({'state': state})
        for number in ['Infinity', '-Infinity', 'NaN', '1e309', '-1e309']:
            with self.subTest(number=number):
                self.assert_rejected_state(state, raw=template.replace('"TIMESTAMP"', number))

    def test_invalid_timestamps_rejected_in_every_progress_section(self):
        for section in set(server.EMPTY) - {'attempts'}:
            for timestamp in [float('inf'), -1, 8640000000000001, True, None, '100']:
                with self.subTest(section=section, timestamp=timestamp):
                    state = self.full_state()
                    next(iter(state[section].values()))['ts'] = timestamp
                    self.assert_rejected_state(state)

    def test_invalid_progress_keys_rejected(self):
        keys = ['__proto__', 'constructor', 'prototype', '../secret', '<img src=x onerror=alert(1)>',
                '', 'x' * 181, 'with space']
        for section in set(server.EMPTY) - {'attempts'}:
            for key in keys:
                with self.subTest(section=section, key=key):
                    state = self.full_state()
                    state[section] = {key: next(iter(state[section].values()))}
                    self.assert_rejected_state(state)

    def test_malicious_attempt_ids_rejected(self):
        for field in ['id', 'qid']:
            for value in ['<img src=x onerror=alert(1)>', 'x" onclick="alert(1)', '../secret', '', 'x' * 181]:
                with self.subTest(field=field, value=value):
                    state = self.empty_state()
                    state['attempts'] = [self.attempt(**{field: value})]
                    self.assert_rejected_state(state)

    def test_invalid_attempt_fields_rejected(self):
        for field, value in [('correct', 1), ('hinted', 'false'), ('revealed', None),
                             ('time', '2026-12-21T10:00:00'), ('due', 'not-a-date'), ('due', None)]:
            with self.subTest(field=field, value=value):
                state = self.empty_state()
                state['attempts'] = [self.attempt(**{field: value})]
                self.assert_rejected_state(state)

    def test_invalid_state_structure_rejected(self):
        for state in [None, [], {}, {**self.empty_state(), 'extra': {}},
                      {**self.empty_state(), 'attempts': {}}, {**self.empty_state(), 'notes': []}]:
            with self.subTest(state=state):
                self.assert_rejected_state(state)

    def test_diagnosis_schema(self):
        _, _, data = self.request('GET', '/api/bootstrap')
        self.assertIsInstance(data['diagnosis'], list)
        self.assertGreaterEqual(len(data['diagnosis']), 6)
        for item in data['diagnosis']:
            with self.subTest(item=item.get('id')):
                self.assertRegex(item['id'], r'^diag[0-9]{2}$')
                for field in ['title', 'scenario', 'tag', 'why']:
                    self.assertIsInstance(item[field], str)
                    self.assertTrue(item[field].strip())
                self.assertIs(type(item['lesson']), int)
                self.assertIn(item['lesson'], range(3))
                self.assertIs(type(item['section']), int)
                self.assertTrue(0 <= item['section'] <= 8)
                for prefix in ['cause', 'check']:
                    options = item[prefix + 'Options']
                    self.assertTrue(4 <= len(options) <= 6)
                    self.assertTrue(all(isinstance(x, str) and x.strip() for x in options))
                    self.assertIs(type(item[prefix]), int)
                    self.assertTrue(0 <= item[prefix] < len(options))

    def test_diagnosis_record_accepted_and_validated(self):
        state = self.empty_state()
        state['diagnosis'] = {'diag01': {'value': {'cause': 0, 'check': 1, 'ok': False}, 'ts': 100}}
        self.assertEqual(self.post('/api/save', {'state': state})['state']['diagnosis'], state['diagnosis'])
        for value in [None, [], 'x', {'cause': 0, 'check': 1}, {'cause': 0, 'check': 1, 'ok': 1},
                      {'cause': True, 'check': 1, 'ok': True}, {'cause': 0, 'check': 1, 'ok': True, 'x': 1},
                      {'cause': 10, 'check': 1, 'ok': True}]:
            with self.subTest(value=value):
                bad = self.empty_state()
                bad['diagnosis'] = {'diag01': {'value': value, 'ts': 100}}
                self.assert_rejected_state(bad)

    def test_recall_marks_validated(self):
        state = self.empty_state()
        state['recall'] = {'lesson-math-0': {'value': [0, 1, 2], 'ts': 5}}
        self.assertEqual(self.post('/api/save', {'state': state})['state']['recall'], state['recall'])
        for marks in [None, 1, 'abc', [0, 0], [3], [-1], [True], [0, '1']]:
            with self.subTest(marks=marks):
                bad = self.empty_state()
                bad['recall'] = {'lesson-math-0': {'value': marks, 'ts': 5}}
                self.assert_rejected_state(bad)

    def test_lablogs_validated(self):
        state = self.empty_state()
        row = {'at': '2026-12-24T10:00:00Z', 'tag': 'ψ=0°', 'vals': [['末端 X / mm', '580.0']]}
        state['lablogs'] = {'lab-0': {'value': [row], 'ts': 5}}
        self.assertEqual(self.post('/api/save', {'state': state})['state']['lablogs'], state['lablogs'])
        for bad_value in [None, 'x', [1], [{'at': '2026', 'tag': 'x'}],
                          [{'at': 1, 'tag': 'x', 'vals': []}], [{'at': '2026', 'tag': 'x', 'vals': [['a']]}],
                          [{'at': '2026', 'tag': 'x', 'vals': [['a', 2]]}],
                          [{'at': '2026', 'tag': 'x', 'vals': [['a' * 201, 'b']]}]]:
            with self.subTest(bad_value=bad_value):
                bad = self.empty_state()
                bad['lablogs'] = {'lab-0': {'value': bad_value, 'ts': 5}}
                self.assert_rejected_state(bad)

    def test_cards_and_rubric_validated(self):
        state = self.empty_state()
        state['cards'] = {'ask-math-0-0-1': {'value': {'known': False, 'due': 1766500000000, 'streak': 0}, 'ts': 5}}
        saved = self.post('/api/save', {'state': state})['state']
        self.assertEqual(saved['cards'], state['cards'])
        for bad_value in [None, [], 'x', {}, {'known': True, 'due': 1}, {'known': 1, 'due': 1, 'streak': 0},
                          {'known': True, 'due': True, 'streak': 0}, {'known': True, 'due': -1, 'streak': 0},
                          {'known': True, 'due': float('inf'), 'streak': 0}, {'known': True, 'due': 1, 'streak': 6},
                          {'known': True, 'due': 1, 'streak': True}, {'known': True, 'due': 1, 'streak': 0, 'x': 1}]:
            with self.subTest(cards=bad_value):
                bad = self.empty_state()
                bad['cards'] = {'ask-math-0-0-1': {'value': bad_value, 'ts': 5}}
                self.assert_rejected_state(bad)
        for bad_value in [None, 1, 'abc', [10], [-1], [True], ['1']]:
            with self.subTest(rubric=bad_value):
                bad = self.empty_state()
                bad['rubric'] = {'project-0': {'value': bad_value, 'ts': 5}}
                self.assert_rejected_state(bad)

    def test_exit_backup_written_and_pruned(self):
        directory = self.root / 'backups'
        directory.mkdir(exist_ok=True)
        for existing in directory.glob('progress-*.json'):
            existing.unlink()
        for i in range(12):
            (directory / f'progress-20260101-0000{i:02d}.json').write_text('{}', 'utf-8')
        saved = server.write_backup()
        self.assertTrue(saved and saved.is_file())
        payload = json.loads(saved.read_text('utf-8'))
        self.assertEqual(payload['app'], 'ArmLab')
        self.assertEqual(payload['state'], server.get_state()[0])
        files = sorted(directory.glob('progress-*.json'))
        self.assertLessEqual(len(files), 10)
        self.assertEqual(files[-1], saved)
        self.assertEqual(list(directory.glob('*.tmp')), [])

    def test_legacy_backup_missing_new_sections_is_upgraded(self):
        legacy = self.full_state()
        for key in ['lessons', 'suspended', 'diagnosis', 'recall', 'lablogs', 'cards', 'rubric']:
            del legacy[key]
        saved = self.post('/api/save', {'state': legacy})
        self.assertEqual(saved['state']['lessons'], {})
        self.assertEqual(saved['state']['suspended'], {})
        self.assertEqual(saved['state']['diagnosis'], {})
        self.assertEqual(saved['state']['recall'], {})
        self.assertEqual(saved['state']['lablogs'], {})
        self.assertEqual(saved['state']['cards'], {})
        self.assertEqual(saved['state']['rubric'], {})
        self.assertEqual(saved['state']['notes'], legacy['notes'])
        self.assertEqual(saved['state']['attempts'], legacy['attempts'])

    def test_new_sections_reject_non_bool_values(self):
        for section in ['lessons', 'suspended']:
            for value in [1, 0, 'true', None, [], {}]:
                with self.subTest(section=section, value=value):
                    state = self.full_state()
                    state[section] = {'lesson-math-0': {'value': value, 'ts': 100}}
                    self.assert_rejected_state(state)

    def test_builtin_questions_mapped_to_sections(self):
        _, _, data = self.request('GET', '/api/bootstrap')
        for question in data['questions']:
            with self.subTest(question=question['id']):
                self.assertIn('section', question)
                self.assertIs(type(question['section']), int)
                self.assertTrue(0 <= question['section'] <= 8)

    def test_static_pages_and_security_headers(self):
        for path, filename in [('/', 'index.html'), ('/index.html', 'index.html'), ('/style.css', 'style.css')]:
            with self.subTest(path=path):
                status, headers, content = self.request('GET', path)
                self.assertEqual(status, 200)
                self.assertEqual(content, (self.root / filename).read_bytes())
                self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
                self.assertEqual(headers['X-Frame-Options'], 'DENY')
                self.assertEqual(headers['Referrer-Policy'], 'no-referrer')
                self.assertIn("frame-ancestors 'none'", headers['Content-Security-Policy'])
                status, _, content = self.request('HEAD', path)
                self.assertEqual((status, content), (200, b''))

    def test_source_and_local_progress_not_exposed(self):
        self.post('/api/save', {'state': self.full_state()})
        self.post('/api/questions', {'questions': [self.question()]})
        for filename in ['server.py', '.local/progress.sqlite3', '.local/custom.json']:
            self.assertTrue((self.root / filename).is_file())
        paths = ['/server.py', '/server.py?download=1', '/.local/', '/.local/progress.sqlite3',
                 '/.local/custom.json', '/%2elocal/progress.sqlite3', '/fundamentals.json', '/runtime/']
        for path in paths:
            for method in ['GET', 'HEAD']:
                with self.subTest(path=path, method=method):
                    status, _, content = self.request(method, path)
                    self.assertEqual(status, 404)
                    if method == 'GET':
                        self.assertEqual(content, {'error': '不存在'})

    def test_runtime_asset_served(self):
        status, _, content = self.request('GET', '/runtime/pyodide.js?v=test')
        self.assertEqual(status, 200)
        self.assertEqual(content, (self.root / 'runtime' / 'pyodide.js').read_bytes())

    def test_runtime_path_traversal_rejected(self):
        paths = ['/runtime/../server.py', '/runtime/../.local/progress.sqlite3',
                 '/runtime/../../server.py', '/runtime/%2e%2e/server.py',
                 '/runtime/%2E%2E%2F.local%2Fprogress.sqlite3',
                 '/runtime/..%2fserver.py', '/runtime/%252e%252e%252fserver.py',
                 '/runtime/..%5cserver.py', '/runtime/pyodide.js/../../server.py',
                 '/runtime/./../server.py', '/runtime//../server.py',
                 '/runtime/../index.html', '/runtime/pyodide.js%00/../server.py']
        for path in paths:
            with self.subTest(path=path):
                status, _, content = self.request('GET', path)
                self.assertEqual(status, 404)
                self.assertEqual(content, {'error': '不存在'})

    def test_custom_valid_numeric_and_choice_questions_persist(self):
        self.assertEqual(self.custom(), [])
        questions = [self.question('custom-int'), self.question('custom-float', answer=-2.5, tol=0.01),
                     self.question('custom-zero', answer=0, tol=0),
                     self.question('custom-choice', choices=['一', '二'], answer=1),
                     self.question('custom-six', choices=list('abcdef'), answer=5)]
        self.assertEqual(self.post('/api/questions', {'questions': questions}), {'added': len(questions)})
        self.assertEqual(self.custom(), questions)
        target = self.root / '.local' / 'custom.json'
        self.assertEqual(json.loads(target.read_text('utf-8')), questions)
        self.stop_http()
        self.initialize_storage()
        self.start_http()
        self.assertEqual(self.custom(), questions)

    def test_custom_learning_fields(self):
        for changes in [{'cue': '方向'}, {'step': '步骤'}, {'lesson': 3}, {'lesson': True},
                        {'check': []}, {'unit': ' '}, {'digits': 11}, {'digits': 1.5}]:
            with self.subTest(changes=changes):
                self.assert_rejected_questions([self.question(**changes)])
        q = self.question(lesson=0, cue='方向', step='步骤', check='验算', unit='cm', digits=2)
        self.post('/api/questions', {'questions': [q]})
        self.assertEqual(self.custom(), [q])

    def test_custom_duplicate_ids_within_batch_rejected(self):
        self.assert_rejected_questions([self.question(), self.question(answer=3)])
        self.assertFalse((self.root / '.local' / 'custom.json').exists())

    def test_custom_existing_duplicate_rejects_entire_batch(self):
        existing = self.question()
        self.post('/api/questions', {'questions': [existing]})
        self.assert_rejected_questions([self.question('custom-new'), self.question(answer=3)])
        self.assertEqual(self.custom(), [existing])

    def test_custom_malformed_choices_and_answers_rejected(self):
        for choices in [None, 'ab', {}, [], ['a'], list('abcdefg'), ['a', 2], ['a', 'x' * 2001]]:
            with self.subTest(choices=repr(choices)[:80]):
                self.assert_rejected_questions([self.question(choices=choices, answer=0)])
        for answer in [-1, 2, 0.0, True, '0', None, [], {}]:
            with self.subTest(answer=answer):
                self.assert_rejected_questions([self.question(choices=['a', 'b'], answer=answer)])
        missing_answer = self.question(choices=['a', 'b'])
        del missing_answer['answer']
        self.assert_rejected_questions([missing_answer])

    def test_custom_invalid_numeric_answers_and_tolerances_rejected(self):
        for field, values in [('answer', [None, True, '2', [], {}, float('inf'), float('nan')]),
                              ('tol', [None, True, '0.1', -0.1, float('inf'), float('nan')])]:
            for value in values:
                with self.subTest(field=field, value=value):
                    self.assert_rejected_questions([self.question(**{field: value})])
        missing_answer = self.question()
        del missing_answer['answer']
        self.assert_rejected_questions([missing_answer])

    def test_custom_invalid_ids_and_metadata_rejected(self):
        for identifier in ['math01', 'custom-', 'custom-../x', 'custom-<img src=x onerror=alert(1)>',
                           'custom-x" onclick="alert(1)', 'custom-' + 'x' * 161, None]:
            with self.subTest(identifier=identifier):
                self.assert_rejected_questions([self.question(identifier)])
        for field, value in [('module', 'unknown'), ('module', []), ('level', True), ('level', 4),
                             ('q', ''), ('tag', None), ('hint', ''), ('why', 'x' * 12001),
                             ('code', []), ('code', 'x' * 12001)]:
            with self.subTest(field=field, value=repr(value)[:80]):
                self.assert_rejected_questions([self.question(**{field: value})])

    def test_custom_invalid_batches_are_atomic(self):
        for rows in [None, {}, [], [self.question(f'custom-{i}') for i in range(501)],
                     [self.question('custom-valid'), {'id': 'custom-invalid'}]]:
            with self.subTest(kind=type(rows).__name__, size=len(rows) if rows is not None else None):
                self.assert_rejected_questions(rows)
        self.assertFalse((self.root / '.local' / 'custom.json').exists())

    def ai_body(self, endpoint):
        return {'endpoint': endpoint, 'key': 'test-only-not-a-secret', 'model': 'test', 'prompt': '测试'}

    def test_ai_non_https_and_unsafe_url_forms_rejected_without_network(self):
        for endpoint in ['http://public.example.test/chat/completions', 'ftp://public.example.test/x',
                         'file:///etc/passwd', '//public.example.test/x', 'https://',
                         'https://user:password@public.example.test/x',
                         'https://public.example.test/x#fragment']:
            with self.subTest(endpoint=endpoint):
                self.post('/api/ai', self.ai_body(endpoint), status=400)
        self.dns.assert_not_called()
        self.opener.assert_not_called()

    def address_info(self, address):
        if ':' in address:
            return (socket.AF_INET6, socket.SOCK_STREAM, socket.IPPROTO_TCP, '', (address, 443, 0, 0))
        return (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, '', (address, 443))

    def test_ai_private_and_local_addresses_rejected_without_network(self):
        self.dns.side_effect = None
        for address in ['127.0.0.1', '0.0.0.0', '10.0.0.1', '172.16.0.1', '192.168.1.1',
                        '169.254.169.254', '100.64.0.1', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1']:
            with self.subTest(address=address):
                self.dns.reset_mock()
                self.dns.return_value = [self.address_info(address)]
                hostname = f'[{address}]' if ':' in address else address
                self.post('/api/ai', self.ai_body(f'https://{hostname}/chat/completions'), status=400)
                self.dns.assert_called_once_with(address, 443)
                self.opener.assert_not_called()

    def test_ai_hostname_with_any_private_dns_result_rejected(self):
        self.dns.side_effect = None
        for addresses in [('8.8.8.8', '10.0.0.1'), ('10.0.0.1', '8.8.8.8'),
                          ('2606:4700:4700::1111', '::1')]:
            with self.subTest(addresses=addresses):
                self.dns.reset_mock()
                self.dns.return_value = [self.address_info(address) for address in addresses]
                self.post('/api/ai', self.ai_body('https://private.example.test/chat/completions'), status=400)
                self.dns.assert_called_once_with('private.example.test', 443)
                self.opener.assert_not_called()


if __name__ == '__main__':
    unittest.main(verbosity=2)
