"""Tests of sonar_artifact_unzip.py: the zips are built byte by byte in the producer's form, then
changed in exactly one field, so every refusal test reaches the check it is about."""

import io
import os
import re
import stat
import struct
import sys
import tempfile
import unittest
import zipfile
import zlib
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPTS))

import sonar_artifact_extract as ex  # noqa: E402
import sonar_artifact_unzip as uz  # noqa: E402
import sonar_changed_areas as ca  # noqa: E402
import sonar_resolve_target as rt  # noqa: E402

REPO_ROOT = SCRIPTS.parent.parent
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "sonarcloud.yml"
REGULAR = 0o100644
DOS_DATE = 33  # 1980-01-01, the date zipfile writes for a ZipInfo without one
CLIENT = "sonar-client-coverage"
NODE = "sonar-node-service-coverage"
BUILD = "sonar-build-output"
META = "sonar-build-metadata"


def deflate(data: bytes, final: bool = True) -> bytes:
    comp = zlib.compressobj(6, zlib.DEFLATED, -15)
    out = comp.compress(data)
    return out + (comp.flush() if final else comp.flush(zlib.Z_SYNC_FLUSH))


class M:
    """One member of a test zip; every attribute may be overridden to break exactly one thing."""

    def __init__(self, name, data=b"x\n", **kw):
        self.name = name if isinstance(name, bytes) else name.encode("ascii")
        self.data = data
        self.method = kw.pop("method", 8)
        self.comp = kw.pop("comp", None)
        self.crc = kw.pop("crc", None)
        self.size = kw.pop("size", None)
        self.csize = kw.pop("csize", None)
        self.local_flags = kw.pop("local_flags", 8)
        self.central_flags = kw.pop("central_flags", 8)
        self.local_method = kw.pop("local_method", None)
        self.version = kw.pop("version", 20)
        self.local_version = kw.pop("local_version", None)
        self.mode = kw.pop("mode", REGULAR)
        self.system = kw.pop("system", 3)
        self.local_crc = kw.pop("local_crc", 0)
        self.local_sizes = kw.pop("local_sizes", (0, 0))
        self.local_extra = kw.pop("local_extra", b"")
        self.central_extra = kw.pop("central_extra", b"")
        self.local_name = kw.pop("local_name", None)
        self.descriptor_sig = kw.pop("descriptor_sig", True)
        self.descriptor_crc = kw.pop("descriptor_crc", None)
        self.central_offset = kw.pop("central_offset", None)
        self.central_disk = kw.pop("central_disk", 0)
        assert not kw, kw
        if self.comp is None:
            self.comp = deflate(data) if self.method == 8 else data
        if self.crc is None:
            self.crc = zlib.crc32(data)
        if self.size is None:
            self.size = len(data)
        if self.csize is None:
            self.csize = len(self.comp)


def make_zip(members, *, prefix=b"", gap_between=b"", gap_before_cd=b"", cd_entries=None, **end):
    out = bytearray(prefix)
    offsets = []
    for index, m in enumerate(members):
        if index and gap_between:
            out += gap_between
        offsets.append(len(out))
        lname = m.local_name if m.local_name is not None else m.name
        out += struct.pack(
            "<4sHHHHHIIIHH", b"PK\3\4", m.local_version or m.version, m.local_flags,
            m.local_method if m.local_method is not None else m.method, 0, DOS_DATE,
            m.local_crc, m.local_sizes[0], m.local_sizes[1], len(lname), len(m.local_extra),
        )
        out += lname + m.local_extra + m.comp
        out += struct.pack(
            "<4sIII", b"PK\7\x08" if m.descriptor_sig else b"\0\0\0\0",
            m.crc if m.descriptor_crc is None else m.descriptor_crc, m.csize, m.size,
        )
    out += gap_before_cd
    cd_offset = len(out)
    cd = bytearray()
    for m, offset in zip(members if cd_entries is None else cd_entries, offsets if cd_entries is None else [offsets[i] for i in range(len(cd_entries))]):
        cd += struct.pack(
            "<4sBBHHHHHIIIHHHHHII", b"PK\1\2", 20, m.system, m.version, m.central_flags, m.method, 0, DOS_DATE,
            m.crc, m.csize, m.size, len(m.name), len(m.central_extra), 0, m.central_disk, 0,
            m.mode << 16, m.central_offset if m.central_offset is not None else offset,
        )
        cd += m.name + m.central_extra
    count = len(members) if cd_entries is None else len(cd_entries)
    fields = dict(disk=0, cd_disk=0, entries_disk=count, entries=count, cd_size=len(cd), cd_off=cd_offset, comment=b"")
    fields.update(end)
    comment = fields["comment"]
    return bytes(out) + bytes(cd) + struct.pack(
        "<4sHHHHIIH", b"PK\5\6", fields["disk"], fields["cd_disk"], fields["entries_disk"],
        fields["entries"], fields["cd_size"], fields["cd_off"], len(comment),
    ) + comment


def client_members(**kw):
    return [M("comps-lcov.info", b"c\n", **kw), M("lcov.info", b"l\n"), M("sdk-lcov.info", b"s\n")]


class Unseekable(io.RawIOBase):
    def __init__(self):
        self.buffer = bytearray()

    def writable(self):
        return True

    def write(self, data):
        self.buffer += data
        return len(data)


def zipfile_bytes(members) -> bytes:
    """The producer's form, written by zipfile through an unseekable stream (an independent writer)."""
    stream = Unseekable()
    with zipfile.ZipFile(stream, "w") as archive:
        for m in members:
            info = zipfile.ZipInfo(m.name.decode())
            info.create_system = 3
            info.external_attr = REGULAR << 16
            info.compress_type = zipfile.ZIP_DEFLATED if m.method == 8 else zipfile.ZIP_STORED
            with archive.open(info, "w") as handle:
                handle.write(m.data)
    return bytes(stream.buffer)


def shapes():
    return {
        META: ([M("metadata.json", b'{"a":1}')], "sonar-metadata-artifact"),
        BUILD: ([M("sonar-binaries.tar", b"T" * 2000, method=0), M("jacoco.xml", b"<r/>")], "sonar-artifact"),
        CLIENT: (client_members(), "sonar-client-artifact"),
        NODE: ([M("lcov.info", b"n\n" * 500)], "sonar-node-service-artifact"),
    }


class Case(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.temp = os.path.realpath(self._tmp.name)

    def place(self, artifact, data, name=None):
        directory = os.path.join(self.temp, uz.ZIPS_DIR, artifact)
        os.makedirs(directory, exist_ok=True)
        path = os.path.join(directory, name or f"{artifact}.zip")
        Path(path).write_bytes(data)
        return path

    def run_main(self, artifact, env=None):
        out, err = io.StringIO(), io.StringIO()
        env = {uz.ENV_TEMP_ROOT: self.temp} if env is None else env
        with redirect_stdout(out), redirect_stderr(err):
            code = uz.main([artifact], env)
        return code, out.getvalue(), err.getvalue()

    def snapshot(self):
        found = set()
        for root, dirs, files in os.walk(self.temp):
            for name in dirs + files:
                found.add(os.path.relpath(os.path.join(root, name), self.temp))
        return found

    def refuse(self, artifact, data, cls, fragment, **place):
        path = self.place(artifact, data, **place)
        before = self.snapshot()
        code, out, err = self.run_main(artifact)
        self.assertEqual(code, 1, err)
        self.assertEqual(out, "")
        self.assertRegex(err, rf"^sonar_artifact_unzip: {cls}: .*{re.escape(fragment)}", f"stderr was: {err}")
        # Nothing was created: no output directory, nothing outside the download directory.
        self.assertEqual(self.snapshot(), before)
        self.assertTrue(os.path.exists(path) or place.get("name"))
        return err


class UnzipsTest(Case):
    def test_unzips_every_artifact(self):
        for artifact, (members, outdir) in shapes().items():
            for writer in (make_zip, zipfile_bytes):
                with self.subTest(artifact=artifact, writer=writer.__name__):
                    self.unzips_one(artifact, members, outdir, writer)
                    shutil_rm(os.path.join(self.temp, outdir))

    def test_builder_matches_the_zipfile_writer(self):
        # The fixtures of the refusal tests come from make_zip: it must equal an independent writer.
        for artifact, (members, _outdir) in shapes().items():
            with self.subTest(artifact=artifact):
                self.assertEqual(make_zip(members), zipfile_bytes(members))

    def unzips_one(self, artifact, members, outdir, writer):
        zip_path = self.place(artifact, writer(members))
        code, out, err = self.run_main(artifact)
        self.assertEqual((code, err), (0, ""))
        total = sum(m.size for m in members)
        self.assertEqual(out, f"unzipped {artifact}: {len(members)} files, {total} bytes\n")
        for m in members:
            path = os.path.join(self.temp, outdir, m.name.decode())
            self.assertEqual(Path(path).read_bytes(), m.data)
            self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o644)
        self.assertFalse(os.path.exists(zip_path))
        self.assertFalse(os.path.exists(os.path.dirname(zip_path)))

    def test_accepts_the_form_zipfile_writes_to_an_unseekable_stream(self):
        stream = Unseekable()
        with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, data in (("comps-lcov.info", b"c\n"), ("lcov.info", b"l\n" * 100), ("sdk-lcov.info", b"s\n")):
                info = zipfile.ZipInfo(name)
                info.create_system = 3
                info.external_attr = REGULAR << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                with archive.open(info, "w") as handle:
                    handle.write(data)
        self.place(CLIENT, bytes(stream.buffer))
        code, out, err = self.run_main(CLIENT)
        self.assertEqual((code, err), (0, ""), err)
        self.assertEqual(Path(self.temp, "sonar-client-artifact", "lcov.info").read_bytes(), b"l\n" * 100)

    def test_unzips_multi_chunk_output(self):
        data = b"a" * (3 * 1024 ** 2 + 1)
        member = M("lcov.info", data)
        self.assertLess(len(member.comp), uz.READ_PIECE_BYTES)
        self.place(NODE, make_zip([member]))
        sizes = []
        real = uz._Writer.write
        with mock.patch.object(uz._Writer, "write", lambda self_, d: (sizes.append(len(d)), real(self_, d))[1]):
            code, _out, err = self.run_main(NODE)
        self.assertEqual((code, err), (0, ""), err)
        self.assertEqual(Path(self.temp, "sonar-node-service-artifact", "lcov.info").read_bytes(), data)
        self.assertLessEqual(max(sizes), uz.OUT_CHUNK_BYTES)
        self.assertGreaterEqual(len(sizes), 4)  # no single unbounded call produced the member

    def test_unzips_when_output_is_pending_after_the_last_input(self):
        # A tiny output bound leaves output inside the decompressor with no input left: the final
        # drain loop must write it, or the count check refuses a valid member.
        data = b"a" * 21
        comp = bytes.fromhex("4b4cc40200")  # raw deflate of 21 "a": with a 7-byte bound the last bytes stay inside
        self.assertEqual(zlib.decompress(comp, -15), data)
        self.place(NODE, make_zip([M("lcov.info", data, comp=comp)]))
        with mock.patch.object(uz, "OUT_CHUNK_BYTES", 7):
            code, _out, err = self.run_main(NODE)
        self.assertEqual((code, err), (0, ""), err)
        self.assertEqual(Path(self.temp, "sonar-node-service-artifact", "lcov.info").read_bytes(), data)

    def test_unzips_at_the_limits(self):
        piece = 1024
        with mock.patch.object(uz, "MAX_LCOV_BYTES", 2 * piece), mock.patch.object(uz, "MAX_LCOV_TOTAL_BYTES", 4 * piece):
            for big in ("comps-lcov.info", "lcov.info", "sdk-lcov.info"):
                with self.subTest(member=big):
                    members = [M(n, (b"x" * (2 * piece if n == big else piece))) for n in
                               ("comps-lcov.info", "lcov.info", "sdk-lcov.info")]
                    # one member at its limit (2 pieces), the others use exactly the rest (2 pieces)
                    members = [m if m.name.decode() == big else M(m.name, b"y" * (piece // 1)) for m in members]
                    members = [m if m.name.decode() == big else M(m.name, b"y" * (piece)) for m in members]
                    self.assertEqual(sum(m.size for m in members), 4 * piece)
                    self.place(CLIENT, make_zip(members))
                    code, _o, err = self.run_main(CLIENT)
                    self.assertEqual((code, err), (0, ""), err)
                    shutil_rm(os.path.join(self.temp, "sonar-client-artifact"))
            with self.subTest(member="node-service"):
                self.place(NODE, make_zip([M("lcov.info", b"z" * (2 * piece))]))
                self.assertEqual(self.run_main(NODE)[0], 0)
        with mock.patch.object(uz, "MAX_TAR_FILE_BYTES", 3000), mock.patch.object(uz, "MAX_JACOCO_BYTES", 500):
            pair = [M("sonar-binaries.tar", b"t" * 3000, method=0), M("jacoco.xml", b"j" * 500)]
            self.place(BUILD, make_zip(pair))
            self.assertEqual(self.run_main(BUILD)[0], 0)
        with mock.patch.object(uz, "MAX_METADATA_BYTES", 100):
            self.place(META, make_zip([M("metadata.json", b"m" * 100)]))
            self.assertEqual(self.run_main(META)[0], 0)


def shutil_rm(path):
    import shutil

    shutil.rmtree(path)


class LayoutTest(Case):
    def test_refuses_download_directory_layout(self):
        # missing directory
        self.refuse_no_place(NODE, "DownloadLayoutError", "is not a directory")
        # link instead of the directory
        os.makedirs(os.path.join(self.temp, uz.ZIPS_DIR))
        elsewhere = os.path.join(self.temp, "elsewhere")
        os.mkdir(elsewhere)
        os.symlink(elsewhere, os.path.join(self.temp, uz.ZIPS_DIR, NODE))
        self.refuse_no_place(NODE, "DownloadLayoutError", "is not a directory")

    def refuse_no_place(self, artifact, cls, fragment, env=None):
        before = self.snapshot()
        code, out, err = self.run_main(artifact, env)
        self.assertEqual(code, 1)
        self.assertEqual(out, "")
        self.assertRegex(err, rf"^sonar_artifact_unzip: {cls}: .*{re.escape(fragment)}")
        self.assertEqual(self.snapshot(), before)

    def test_refuses_an_empty_download_directory(self):
        os.makedirs(os.path.join(self.temp, uz.ZIPS_DIR, NODE))
        self.refuse_no_place(NODE, "DownloadLayoutError", "must hold exactly")

    def test_refuses_second_file_link_and_other_name(self):
        good = make_zip([M("lcov.info")])
        path = self.place(NODE, good)
        Path(os.path.dirname(path), "extra.txt").write_text("x")
        self.refuse_no_place(NODE, "DownloadLayoutError", "must hold exactly")
        os.unlink(os.path.join(os.path.dirname(path), "extra.txt"))
        os.unlink(path)
        os.symlink(__file__, path)
        self.refuse_no_place(NODE, "DownloadLayoutError", "not a regular file")
        os.unlink(path)
        Path(os.path.dirname(path), "lcov.info").write_bytes(b"raw upload")
        self.refuse_no_place(NODE, "DownloadLayoutError", "must hold exactly")

    def test_refuses_zip_larger_than_the_cap(self):
        with mock.patch.object(uz, "MAX_LCOV_BYTES", 10), mock.patch.object(uz, "ZIP_OVERHEAD_BYTES", 0):
            self.refuse(NODE, b"\0" * 30, "DownloadLayoutError", "limit is")

    def test_refuses_non_zip(self):
        self.refuse(NODE, b"\0" * 64, "ZipFormatError", "no end-of-central-directory")


class EndRecordTest(Case):
    def test_refuses_end_record_shapes(self):
        members = lambda: [M("lcov.info")]  # noqa: E731
        cases = [
            ("comment after the record", dict(comment=b"c"), "no end-of-central-directory"),
            ("disk", dict(disk=1), "several disks"),
            ("cd disk", dict(cd_disk=1), "several disks"),
            ("unequal counts", dict(entries_disk=2), "counts 2 and 1"),
            ("count above", dict(entries_disk=2, entries=2), "2 entries, 1 are expected"),
            ("count below", dict(entries_disk=0, entries=0), "0 entries, 1 are expected"),
            ("cd over 64 KiB", dict(cd_size=70000), "limit is 65536"),
            ("cd short of record", dict(cd_size=10), "does not end where"),
            ("zip64 placeholder", dict(entries=0xFFFF, entries_disk=0xFFFF), "ZIP64 placeholder"),
            ("zip64 offset", dict(cd_off=0xFFFFFFFF), "ZIP64 placeholder"),
        ]
        for label, end, fragment in cases:
            with self.subTest(label=label):
                self.refuse(NODE, make_zip(members(), **end), "ZipFormatError", fragment)

    def test_refuses_comment_length_in_the_end_record(self):
        data = bytearray(make_zip([M("lcov.info")]))
        data[-2:] = struct.pack("<H", 1)
        self.refuse(NODE, bytes(data), "ZipFormatError", "has a comment")

    def test_refuses_zip64_locator(self):
        data = make_zip([M("lcov.info")])
        locator = b"PK\6\7" + b"\0" * 16
        self.refuse(NODE, data[:-22] + locator + data[-22:], "ZipFormatError", "ZIP64 end-of-central-directory locator")

    def test_refuses_zip64_extra(self):
        extra = struct.pack("<HHQ", 1, 8, 5)
        self.refuse(NODE, make_zip([M("lcov.info", central_extra=extra)]), "ZipFormatError", "extra field or comment")
        # A local extra field shifts every later offset, so the coverage check refuses it first ...
        self.refuse(NODE, make_zip([M("lcov.info", local_extra=extra)]), "ZipFormatError", "bytes between the last member")
        # ... and a local header that only claims one is refused by its own check.
        claimed = bytearray(make_zip([M("lcov.info")]))
        claimed[28:30] = struct.pack("<H", 4)
        self.refuse(NODE, bytes(claimed), "ZipFormatError", "extra field or another name length")

    def test_refuses_gaps_and_prefix(self):
        cases = [
            ("prefix", make_zip(client_members(), prefix=b"X"), "gap or overlap"),
            ("between", make_zip(client_members(), gap_between=b"X"), "gap or overlap"),
            ("before cd", make_zip(client_members(), gap_before_cd=b"X"), "bytes between the last member"),
        ]
        for label, data, fragment in cases:
            with self.subTest(label=label):
                self.refuse(CLIENT, data, "ZipFormatError", fragment)
        shared = client_members()
        shared[1].central_offset = shared[0].central_offset = 0
        with self.subTest(label="same local header twice"):
            self.refuse(CLIENT, make_zip(shared), "ZipFormatError", "gap or overlap")
        with self.subTest(label="fewer central entries than counted"):
            members = client_members()
            self.refuse(CLIENT, make_zip(members, cd_entries=members[:2], entries=3, entries_disk=3), "ZipFormatError", "holds 2 entries, 3 are expected")

    def test_refuses_truncated_and_out_of_range(self):
        for size in (0, 21):
            with self.subTest(size=size):
                self.refuse(NODE, b"\0" * size, "DownloadLayoutError", "too short") if size else self.refuse(NODE, b"", "DownloadLayoutError", "too short")
        end = make_zip([M("lcov.info")])[-22:]
        for size in (22, 30, 41):
            with self.subTest(size=size):
                data = (b"\0" * (size - 22)) + end
                requests = []
                real = uz._pread
                with mock.patch.object(
                    uz, "_pread", lambda fd, total, length, offset: (requests.append((length, offset, total)), real(fd, total, length, offset))[1]
                ):
                    self.refuse(NODE, data, "ZipFormatError", "does not end where the end record starts")
                self.assertTrue(requests)
                self.assertTrue(all(0 <= o and o + n <= t for n, o, t in requests), requests)
        with self.subTest(case="offset past the central directory"):
            self.refuse(NODE, make_zip([M("lcov.info", central_offset=10_000)]), "ZipFormatError", "gap or overlap")
        with self.subTest(case="compressed size runs past the file"):
            self.refuse(NODE, make_zip([M("lcov.info", csize=10_000)]), "ZipFormatError", "runs past the central directory")
        with self.subTest(case="read helper range check"):
            path = os.path.join(self.temp, "blob")
            Path(path).write_bytes(b"0123456789")
            fd = os.open(path, os.O_RDONLY)
            self.addCleanup(os.close, fd)
            for length, offset in ((6, 5), (1, -1), (-1, 0)):
                with self.assertRaisesRegex(uz.ZipFormatError, "outside the 10-byte zip"):
                    uz._pread(fd, 10, length, offset)
            self.assertEqual(uz._pread(fd, 10, 5, 5), b"56789")
        with self.subTest(case="short read"):
            self.place(NODE, make_zip([M("lcov.info")]))
            real = os.pread
            with mock.patch.object(uz.os, "pread", lambda fd, n, off: real(fd, n, off)[:-1] if n > 4 else real(fd, n, off)):
                code, _o, err = self.run_main(NODE)
            self.assertEqual(code, 1)
            self.assertIn("ZipFormatError: ", err)
            self.assertIn("short read", err)


class MemberTest(Case):
    def test_refuses_names_outside_the_expected_set(self):
        names = {
            "traversal": b"a/../../x", "deep": b"a/../../../x", "dotdot": b"../x", "absolute": b"/tmp/x",
            "backslash": b"a\\..\\x", "directory": b"lcov.info/", "jacoco": b"jacoco.xml",
            "nul": b"lcov.info\0../x",
        }
        for label, name in names.items():
            with self.subTest(label=label):
                self.refuse(NODE, make_zip([M(name)]), "MemberError", "is not one the artifact may hold")
        with self.subTest(label="local name differs"):
            self.refuse(NODE, make_zip([M("lcov.info", local_name=b"lcov.infx")]), "ZipFormatError", "local name differs")

    def test_refuses_duplicate_member(self):
        members = [M("lcov.info"), M("lcov.info"), M("sdk-lcov.info")]
        self.refuse(CLIENT, make_zip(members), "MemberError", "duplicate member lcov.info")

    def test_refuses_member_form(self):
        cases = [
            ("link mode", dict(mode=0o120777), "not a regular file"),
            ("type bits 0", dict(mode=0o644), "not a regular file"),
            ("directory mode", dict(mode=0o040755), "not a regular file"),
            ("fifo mode", dict(mode=0o010644), "not a regular file"),
            ("system 0", dict(system=0), "created by system"),
            ("encryption bit 0", dict(central_flags=9), "encrypted member"),
            ("encryption bit 6", dict(central_flags=0x48), "encrypted member"),
            ("bzip2", dict(method=12), "method 12"),
            ("lzma", dict(method=14), "method 14"),
            ("local flags differ", dict(local_flags=0), "local header differs"),
            ("local method differs", dict(local_method=0), "local header differs"),
            ("version 45", dict(version=45, local_version=45), "version needed 45"),
            ("local crc", dict(local_crc=7), "holds a CRC or size"),
            ("local sizes", dict(local_sizes=(1, 1)), "holds a CRC or size"),
            ("descriptor without signature", dict(descriptor_sig=False), "no signature"),
            ("descriptor crc", dict(descriptor_crc=1), "descriptor differs"),
            ("other disk", dict(central_disk=1), "another disk"),
        ]
        for label, kw, fragment in cases:
            with self.subTest(label=label):
                self.refuse(NODE, make_zip([M("lcov.info", **kw)]), "ZipFormatError", fragment)

    def test_refuses_declared_size_over_limit(self):
        self.refuse(NODE, make_zip([M("lcov.info", size=uz.MAX_LCOV_BYTES + 1)]), "MemberError", "is over the limit")
        self.refuse(META, make_zip([M("metadata.json", b"m" * 4097)]), "MemberError", "is over the limit")

    def test_refuses_artifact_total_over_limit(self):
        with mock.patch.object(uz, "MAX_LCOV_BYTES", 100), mock.patch.object(uz, "MAX_LCOV_TOTAL_BYTES", 150):
            members = [M("comps-lcov.info", b"a" * 60), M("lcov.info", b"b" * 60), M("sdk-lcov.info", b"c" * 60)]
            self.refuse(CLIENT, make_zip(members), "MemberError", "over the artifact limit 150")

    def test_tar_file_limit_is_its_own(self):
        with mock.patch.object(uz, "MAX_TAR_FILE_BYTES", 1000):
            ok = [M("sonar-binaries.tar", b"t" * 1000, method=0), M("jacoco.xml", b"j")]
            self.place(BUILD, make_zip(ok))
            self.assertEqual(self.run_main(BUILD)[0], 0)
            over = [M("sonar-binaries.tar", b"t" * 1001, method=0), M("jacoco.xml", b"j")]
            self.refuse(BUILD, make_zip(over), "MemberError", "is over the limit 1000")

    def test_refuses_stream_mismatches(self):
        data = b"hello world\n" * 10
        good = deflate(data)
        cases = [
            ("short declaration", dict(size=len(data) - 1, crc=zlib.crc32(data[:-1])), "more data than declared"),
            ("long declaration", dict(size=len(data) + 1, crc=zlib.crc32(data + b"?")), "less data than declared"),
            ("wrong crc", dict(crc=zlib.crc32(data) ^ 1), "CRC mismatch"),
            ("trailing bytes in the piece", dict(comp=good + b"XY", csize=len(good) + 2), "data after the end"),
            ("no final block", dict(comp=deflate(data, final=False)), "deflate stream has no end"),
            ("malformed", dict(comp=b"\xff\xff\xff\xff"), "malformed deflate data"),
        ]
        for label, kw, fragment in cases:
            with self.subTest(label=label):
                self.refuse(NODE, make_zip([M("lcov.info", data, **kw)]), "MemberError", fragment)

    def test_trailing_bytes_in_a_later_piece_stop_the_reading(self):
        data = b"hello world\n" * 10
        good = deflate(data)
        member = M("lcov.info", data, comp=good + b"X" * 40, csize=len(good) + 40)
        reads = []
        real = uz._pread
        with mock.patch.object(uz, "READ_PIECE_BYTES", len(good)), mock.patch.object(
            uz, "_pread", lambda fd, size, length, offset: (reads.append(offset), real(fd, size, length, offset))[1]
        ):
            self.refuse(NODE, make_zip([member]), "MemberError", "data after the end")
        data_start = 30 + len(b"lcov.info")
        later = [o for o in reads if data_start + len(good) <= o < data_start + len(good) + 40]
        self.assertEqual(later, [], reads)

    def test_declared_size_larger_than_a_stream_that_ends_early(self):
        data = b"abc"
        self.refuse(NODE, make_zip([M("lcov.info", data, size=10, crc=zlib.crc32(data))]), "MemberError", "less data than declared")


class OutputTest(Case):
    def test_refuses_existing_output(self):
        self.place(NODE, make_zip([M("lcov.info")]))
        out = os.path.join(self.temp, "sonar-node-service-artifact")
        os.mkdir(out)
        Path(out, "sentinel").write_bytes(b"keep")
        code, _o, err = self.run_main(NODE)
        self.assertEqual(code, 1)
        self.assertIn("OutputError: cannot create", err)
        self.assertEqual(Path(out, "sentinel").read_bytes(), b"keep")
        os.unlink(os.path.join(out, "sentinel"))
        os.rmdir(out)
        target = os.path.join(self.temp, "elsewhere")
        os.mkdir(target)
        Path(target, "sentinel").write_bytes(b"keep")
        os.symlink(target, out)
        code, _o, err = self.run_main(NODE)
        self.assertEqual(code, 1)
        self.assertRegex(err, r"^sonar_artifact_unzip: OutputError: cannot create .*sonar-node-service-artifact")
        self.assertEqual(os.listdir(target), ["sentinel"])
        self.assertEqual(os.readlink(out), target)
        self.assertTrue(os.path.exists(os.path.join(self.temp, uz.ZIPS_DIR, NODE, f"{NODE}.zip")))
        self.assertEqual(Path(target, "sentinel").read_bytes(), b"keep")

    def test_write_helper_refuses_existing_link(self):
        target = os.path.join(self.temp, "victim")
        Path(target).write_bytes(b"original")
        path = os.path.join(self.temp, "out.info")
        os.symlink(target, path)
        member = uz.Member("lcov.info", 10, 20, 8, 8, 0, 0, 0, 0)
        created = []
        with self.assertRaises(uz.OutputError):
            uz.write_member(-1, 0, member, path, created)
        self.assertEqual(Path(target).read_bytes(), b"original")
        self.assertEqual(created, [])
        # O_NOFOLLOW alone refuses the link; an existing regular file is refused by O_EXCL only.
        existing = os.path.join(self.temp, "existing.info")
        Path(existing).write_bytes(b"sentinel")
        with self.assertRaises(uz.OutputError):
            uz.write_member(-1, 0, member, existing, created)
        self.assertEqual(Path(existing).read_bytes(), b"sentinel")
        self.assertEqual(created, [])

    def test_cleanup_after_late_failure(self):
        members = client_members()
        members[2].crc = 1  # the third member fails its CRC, after the first two are written
        members[2].descriptor_crc = None
        self.place(CLIENT, make_zip(members))
        sentinel_dir = os.path.join(self.temp, "sonar-staging")
        os.mkdir(sentinel_dir)
        Path(sentinel_dir, "sentinel").write_bytes(b"keep")
        other = os.path.join(self.temp, "sonar-artifact")
        os.mkdir(other)
        Path(other, "sentinel").write_bytes(b"keep2")
        code, _o, err = self.run_main(CLIENT)
        self.assertEqual(code, 1)
        self.assertIn("MemberError: sdk-lcov.info: CRC mismatch", err)
        self.assertFalse(os.path.exists(os.path.join(self.temp, "sonar-client-artifact")))
        self.assertEqual(Path(sentinel_dir, "sentinel").read_bytes(), b"keep")
        self.assertEqual(Path(other, "sentinel").read_bytes(), b"keep2")
        self.assertTrue(os.path.exists(os.path.join(self.temp, uz.ZIPS_DIR, CLIENT, f"{CLIENT}.zip")))

    def test_unlink_failure_is_before_commit(self):
        zip_path = self.place(NODE, make_zip([M("lcov.info")]))
        real = os.unlink

        def failing(path, *a, **k):
            if path == zip_path:
                raise OSError(13, "denied")
            return real(path, *a, **k)

        with mock.patch.object(uz.os, "unlink", failing):
            code, _o, err = self.run_main(NODE)
        self.assertEqual(code, 1)
        self.assertIn("OutputError: cannot remove", err)
        self.assertFalse(os.path.exists(os.path.join(self.temp, "sonar-node-service-artifact")))
        self.assertTrue(os.path.exists(zip_path))

    def _failing_close(self, which):
        """os.close that really closes, then raises, for the first output file or the input zip."""
        opened = {}
        real_open, real_close = os.open, os.close

        def open_(path, *a, **k):
            fd = real_open(path, *a, **k)
            opened[fd] = str(path)
            return fd

        def close_(fd):
            real_close(fd)
            path = opened.pop(fd, "")
            if (which == "output" and path.endswith("sonar-node-service-artifact/lcov.info")) or (
                which == "input" and path.endswith(".zip")
            ):
                raise OSError(5, "close failed")

        return open_, close_

    def test_close_failure_is_a_refusal_and_cleans_up(self):
        for which, fragment in (("output", "cannot close"), ("input", "cannot close")):
            with self.subTest(which=which):
                zip_path = self.place(NODE, make_zip([M("lcov.info", b"data\n")]))
                open_, close_ = self._failing_close(which)
                with mock.patch.object(uz.os, "open", open_), mock.patch.object(uz.os, "close", close_):
                    code, out, err = self.run_main(NODE)
                self.assertEqual((code, out), (1, ""))
                self.assertRegex(err, rf"^sonar_artifact_unzip: OutputError: {fragment}")
                self.assertTrue(os.path.exists(zip_path))
                self.assertFalse(os.path.exists(os.path.join(self.temp, "sonar-node-service-artifact")))

    def test_failure_after_commit(self):
        zip_path = self.place(NODE, make_zip([M("lcov.info", b"data\n")]))
        with mock.patch.object(uz.os, "rmdir", side_effect=OSError(16, "busy")):
            code, out, err = self.run_main(NODE)
        self.assertEqual(code, 1)
        self.assertIn("OutputError: cleanup after commit failed", err)
        self.assertEqual(Path(self.temp, "sonar-node-service-artifact", "lcov.info").read_bytes(), b"data\n")
        self.assertFalse(os.path.exists(zip_path))

    def test_cleanup_failure_reports_both(self):
        members = client_members()
        members[2].crc = 1
        self.place(CLIENT, make_zip(members))
        with mock.patch.object(uz.os, "rmdir", side_effect=OSError(16, "busy")):
            code, _o, err = self.run_main(CLIENT)
        self.assertEqual(code, 1)
        self.assertIn("CRC mismatch", err)
        self.assertIn("cleanup also failed", err)

    def test_main_exit_codes(self):
        self.place(NODE, make_zip([M("lcov.info")]))
        self.assertEqual(self.run_main(NODE)[0], 0)
        with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as raised:
            uz.main(["sonar-unknown"], {uz.ENV_TEMP_ROOT: self.temp})
        self.assertEqual(raised.exception.code, 2)
        file_path = os.path.join(self.temp, "afile")
        Path(file_path).write_text("x")
        cases = (
            ("", "must be an absolute path"),
            ("relative/path", "must be an absolute path"),
            (file_path, "is not a directory"),
            (os.path.join(self.temp, "missing"), "is not a directory"),
        )
        for value, fragment in cases:
            with self.subTest(value=value):
                before = self.snapshot()
                code, out, err = self.run_main(NODE, env={uz.ENV_TEMP_ROOT: value})
                self.assertEqual((code, out), (1, ""))
                self.assertEqual(self.snapshot(), before)
                self.assertRegex(err, rf"^sonar_artifact_unzip: DownloadLayoutError: .*{re.escape(fragment)}")


class TwoStageTest(Case):
    def test_lcov_limits_in_two_stages(self):
        # Scaled 1:1 MiB -> 1 byte: the client artifact is unzipped at 128, the node-service one at 64.
        with mock.patch.object(uz, "MAX_LCOV_BYTES", 64), mock.patch.object(uz, "MAX_LCOV_TOTAL_BYTES", 128):
            client = [M("comps-lcov.info", b"a" * 64), M("lcov.info", b"b" * 32), M("sdk-lcov.info", b"c" * 32)]
            self.place(CLIENT, make_zip(client))
            self.assertEqual(self.run_main(CLIENT)[0], 0)
            self.place(NODE, make_zip([M("lcov.info", b"n" * 64)]))
            self.assertEqual(self.run_main(NODE)[0], 0)
        paths = [
            os.path.join(self.temp, "sonar-client-artifact", name) for name in ("lcov.info", "comps-lcov.info", "sdk-lcov.info")
        ]
        node = [os.path.join(self.temp, "sonar-node-service-artifact", "lcov.info")]
        # every report is within its own limit, and the client reports alone are within the combined one ...
        ex._check_report_files(paths, 64, 128)
        # ... but the validator's rule counts all four reports together.
        with self.assertRaisesRegex(ex.CoverageReportError, "192 bytes together, limit is 128"):
            ex._check_report_files([*paths, *node], 64, 128)


class AgreementTest(unittest.TestCase):
    def test_limits_match_the_validators(self):
        self.assertEqual(uz.MAX_METADATA_BYTES, rt.MAX_METADATA_BYTES)
        self.assertEqual(uz.MAX_JACOCO_BYTES, ex.MAX_JACOCO_BYTES)
        self.assertEqual(uz.MAX_LCOV_BYTES, ex.MAX_LCOV_BYTES)
        self.assertEqual(uz.MAX_LCOV_TOTAL_BYTES, ex.MAX_LCOV_TOTAL_BYTES)
        self.assertEqual(uz.MAX_TAR_FILE_BYTES, ex.MAX_TOTAL_BYTES + 512 * 1024 ** 2)

    def test_lcov_table_ratios(self):
        # P10 bounds each artifact; the validator keeps the combined rule across all reports.
        self.assertEqual(uz.artifact_table()[CLIENT][2], ex.MAX_LCOV_TOTAL_BYTES)
        self.assertEqual(uz.artifact_table()[NODE][2], ex.MAX_LCOV_BYTES)
        self.assertGreater(uz.artifact_table()[CLIENT][2] + uz.artifact_table()[NODE][2], ex.MAX_LCOV_TOTAL_BYTES)

    def test_outputs_match_required_inputs(self):
        table = uz.artifact_table()
        areas = {
            ca.AREA_JAVA: (BUILD, "sonar-artifact"),
            ca.AREA_CLIENT: (CLIENT, "sonar-client-artifact"),
            ca.AREA_NODE_SERVICE: (NODE, "sonar-node-service-artifact"),
        }
        for area, (artifact, outdir) in areas.items():
            expected = {f"{outdir}/{name}" for name in table[artifact][1]}
            self.assertEqual(set(ca.REQUIRED_INPUTS[area]), expected)
        self.assertEqual(table[META][0], "sonar-metadata-artifact")

    def test_quote_matches_extract(self):
        for text in ("plain", "a\nb", "x::y:::z", "##[error]", "é" * 300, "\x1b[31m"):
            self.assertEqual(uz._quote(text), ex._quote(text))


class WorkflowTest(unittest.TestCase):
    PAIRS = (
        (META, "Download build metadata", "Unzip build metadata", None),
        (BUILD, "Download build output", "Unzip build output", "java"),
        (CLIENT, "Download client coverage", "Unzip client coverage", "client"),
        (NODE, "Download node-service coverage", "Unzip node-service coverage", "node_service"),
    )

    @unittest.skipUnless(WORKFLOW.exists(), "the self-test checkout has no .github/workflows (sparse)")
    def test_workflow_pairs(self):
        text = WORKFLOW.read_text()
        self.assertNotIn("d3f86a106a0bac45b974a628896c90dbdf5c8093", text)
        for artifact, download, unzip, area in self.PAIRS:
            cond = f"        if: steps.areas.outputs.{area} == 'true'\n" if area else ""
            expected = (
                f"      - name: {download}\n{cond}"
                "        uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2\n"
                "        with:\n"
                f"          name: {artifact}\n"
                "          run-id: ${{ github.event.workflow_run.id }}\n"
                "          github-token: ${{ github.token }}\n"
                f"          path: ${{{{ runner.temp }}}}/sonar-zips/{artifact}\n"
                "          skip-decompress: true\n"
                "          digest-mismatch: error\n"
                "\n"
                f"      - name: {unzip}\n{cond}"
                f'        run: python3 -I "$RUNNER_TEMP/trusted/sonar_artifact_unzip.py" {artifact}\n'
            )
            self.assertIn(expected, text, artifact)
        self.assertIn(".github/scripts/sonar_artifact_unzip.py", text)


if __name__ == "__main__":
    unittest.main()
