#!/usr/bin/env python3
"""Unpack one downloaded SonarCloud artifact zip into the directory the later steps read.

Runs in the TRUSTED SonarCloud job (trusted copy from the default branch). The build job's
artifacts are PR-controlled, so the zip is not extracted by `actions/download-artifact`
(`skip-decompress: true` saves it as it is). This script reads it with its own parser, which
accepts only the one form the pinned `upload-artifact` writes, and writes only the files the
artifact is expected to hold, with the names from its own table, into a new directory.

Usage: python3 -I sonar_artifact_unzip.py ARTIFACT        (ARTIFACT: a key of the table)
Every path is a fixed join of $RUNNER_TEMP and the table; the script takes no path argument.

Accepted form (docs in the CI plan, P10 §4): the members from offset 0, each a local header
(flags 0x0008, method 8 or 0, CRC and sizes 0, no extra field), the data, a 16-byte data
descriptor; then the central directory, then the 22-byte end record, with nothing between or
around them. Anything else (a prefix, a gap, ZIP64, a link, encryption, another method, a name
outside the table, a duplicate, a missing member, a size over the limit, a stream that ends
early, late or never) is refused before or while writing, and what this run created is removed.

Limits: it proves only that the expected regular files, within the limits, were written into a
fresh directory, and nothing else anywhere. It says nothing about their content (the validators
check that). It does not bound the download itself: the zip is as large as the build uploaded it,
so a huge upload can fill the disk before this script runs; that only fails the job. Any other
valid zip form (a future `upload-artifact`, for example) is refused, so the job fails closed.
"""

import argparse
import errno
import os
import re
import stat
import struct
import sys
import zlib

ENV_TEMP_ROOT = "RUNNER_TEMP"
ZIPS_DIR = "sonar-zips"
EXIT_OK = 0
EXIT_FAILURE = 1

MAX_ECHO = 200
MIB = 1024 ** 2
GIB = 1024 ** 3
# Copies of the limits of the validators; a test checks each one equal to its source.
MAX_METADATA_BYTES = 4096  # sonar_resolve_target.MAX_METADATA_BYTES
MAX_JACOCO_BYTES = 64 * MIB  # sonar_artifact_extract.MAX_JACOCO_BYTES
MAX_LCOV_BYTES = 64 * MIB  # sonar_artifact_extract.MAX_LCOV_BYTES
MAX_LCOV_TOTAL_BYTES = 128 * MIB  # sonar_artifact_extract.MAX_LCOV_TOTAL_BYTES
# The tar FILE: validate_archive limits the sum of the members' payload sizes to 3 GiB
# (sonar_artifact_extract.MAX_TOTAL_BYTES); the file adds a 512-byte header per member, padding
# to 512 bytes and long-name records, budgeted as 512 MiB (2,684 bytes at 200,000 members).
MAX_TAR_FILE_BYTES = 3 * GIB + 512 * MIB

MAX_CD_BYTES = 64 * 1024
ZIP_OVERHEAD_BYTES = MIB
READ_PIECE_BYTES = MIB
OUT_CHUNK_BYTES = MIB
FILE_MODE = 0o644
DIR_MODE = 0o755

SIG_LOCAL = b"PK\x03\x04"
SIG_CENTRAL = b"PK\x01\x02"
SIG_END = b"PK\x05\x06"
SIG_ZIP64_LOCATOR = b"PK\x06\x07"
SIG_DESCRIPTOR = b"PK\x07\x08"
LOCAL_FMT = struct.Struct("<4sHHHHHIIIHH")
CENTRAL_FMT = struct.Struct("<4sBBHHHHHIIIHHHHHII")
END_FMT = struct.Struct("<4sHHHHIIH")
DESCRIPTOR_FMT = struct.Struct("<4sIII")
LOCAL_SIZE = LOCAL_FMT.size
CENTRAL_SIZE = CENTRAL_FMT.size
END_SIZE = END_FMT.size
DESCRIPTOR_SIZE = DESCRIPTOR_FMT.size
ZIP64_LOCATOR_SIZE = 20
FLAG_DESCRIPTOR = 0x0008
METHOD_STORED = 0
METHOD_DEFLATE = 8
MAX_VERSION_NEEDED = 20
SYSTEM_UNIX = 3
ZIP64_16 = 0xFFFF
ZIP64_32 = 0xFFFFFFFF


class UnzipError(Exception):
    """Base of every refusal; main prints it and exits 1."""


class DownloadLayoutError(UnzipError):
    """The download directory or the zip file is not what the download step leaves."""


class ZipFormatError(UnzipError):
    """The zip structure is not the accepted form (or cannot be read)."""


class MemberError(UnzipError):
    """A member's name, size or data is not acceptable."""


class OutputError(UnzipError):
    """The output directory or a file could not be created, written or cleaned."""


def artifact_table() -> dict:
    """Artifact -> (output directory, {member: limit}, artifact limit), from the module limits."""
    return {
        "sonar-build-metadata": (
            "sonar-metadata-artifact",
            {"metadata.json": MAX_METADATA_BYTES},
            MAX_METADATA_BYTES,
        ),
        "sonar-build-output": (
            "sonar-artifact",
            {"sonar-binaries.tar": MAX_TAR_FILE_BYTES, "jacoco.xml": MAX_JACOCO_BYTES},
            MAX_TAR_FILE_BYTES + MAX_JACOCO_BYTES,
        ),
        "sonar-client-coverage": (
            "sonar-client-artifact",
            {
                "lcov.info": MAX_LCOV_BYTES,
                "comps-lcov.info": MAX_LCOV_BYTES,
                "sdk-lcov.info": MAX_LCOV_BYTES,
            },
            MAX_LCOV_TOTAL_BYTES,
        ),
        "sonar-node-service-coverage": (
            "sonar-node-service-artifact",
            {"lcov.info": MAX_LCOV_BYTES},
            MAX_LCOV_BYTES,
        ),
    }


ARTIFACT_NAMES = tuple(artifact_table())


def _quote(text: str) -> str:
    """At most MAX_ECHO characters of a name or system message, for a message.

    A copy of sonar_artifact_extract._quote (a test checks the two agree): a character that is not
    printable is written as a backslash escape, and the workflow-command markers `::` and `##[`
    are broken up, so untrusted text cannot start a line of its own in the Actions log.
    """
    shown = "".join(
        char if char.isprintable() else char.encode("unicode_escape").decode("ascii")
        for char in text[: MAX_ECHO + 1]
    )
    shown = re.sub(r":(?=:)", ":\\\\", shown).replace("##[", "#\\#[")
    return shown if len(shown) <= MAX_ECHO and len(text) <= MAX_ECHO else shown[:MAX_ECHO] + "..."


def _quote_bytes(raw: bytes) -> str:
    return _quote(raw.decode("utf-8", errors="backslashreplace"))


def _is_real_directory(path: str) -> bool:
    try:
        return stat.S_ISDIR(os.lstat(path).st_mode)
    except OSError:
        return False


def check_temp_root(value: str) -> str:
    if not value or not os.path.isabs(value):
        raise DownloadLayoutError(f"{ENV_TEMP_ROOT} must be an absolute path")
    if not _is_real_directory(value):
        raise DownloadLayoutError(f"{ENV_TEMP_ROOT} is not a directory")
    return value


def _pread(fd: int, size: int, length: int, offset: int) -> bytes:
    """Exactly `length` bytes at `offset` of a file of `size` bytes, or ZipFormatError."""
    if offset < 0 or length < 0 or offset + length > size:
        raise ZipFormatError(f"read of {length} bytes at {offset} is outside the {size}-byte zip")
    try:
        data = os.pread(fd, length, offset)
    except OSError as exc:
        raise ZipFormatError(f"cannot read the zip: {_quote(str(exc))}") from exc
    if len(data) != length:
        raise ZipFormatError(f"short read of the zip at {offset}: {len(data)} of {length} bytes")
    return data


class Member:
    """One central-directory entry, checked against the table."""

    def __init__(self, name, limit, version, flags, method, crc, csize, size, offset):
        self.name = name
        self.limit = limit
        self.version = version
        self.flags = flags
        self.method = method
        self.crc = crc
        self.csize = csize
        self.size = size
        self.offset = offset

    @property
    def name_bytes(self) -> bytes:
        return self.name.encode("ascii")

    @property
    def data_start(self) -> int:
        return self.offset + LOCAL_SIZE + len(self.name_bytes)

    @property
    def end(self) -> int:
        return self.data_start + self.csize + DESCRIPTOR_SIZE


def check_download(temp_root: str, artifact: str, max_zip_bytes: int) -> str:
    """Step 1: the download directory holds exactly the one zip; returns its path."""
    zips = os.path.join(temp_root, ZIPS_DIR)
    directory = os.path.join(zips, artifact)
    for path in (zips, directory):
        if not _is_real_directory(path):
            raise DownloadLayoutError(f"{_quote(path)} is not a directory")
    try:
        entries = os.listdir(directory)
    except OSError as exc:
        raise DownloadLayoutError(f"cannot list {_quote(directory)}: {_quote(str(exc))}") from exc
    expected = f"{artifact}.zip"
    if entries != [expected]:
        raise DownloadLayoutError(
            f"{_quote(directory)} must hold exactly {expected}, it holds: "
            f"{_quote(', '.join(sorted(entries)))}"
        )
    path = os.path.join(directory, expected)
    try:
        info = os.lstat(path)
    except OSError as exc:
        raise DownloadLayoutError(f"cannot read {_quote(path)}: {_quote(str(exc))}") from exc
    if not stat.S_ISREG(info.st_mode):
        raise DownloadLayoutError(f"{_quote(path)} is not a regular file")
    if info.st_size < END_SIZE:
        raise DownloadLayoutError(f"{_quote(path)} is {info.st_size} bytes, too short for a zip")
    if info.st_size > max_zip_bytes:
        raise DownloadLayoutError(f"{_quote(path)} is {info.st_size} bytes, limit is {max_zip_bytes}")
    return path


def read_central_directory(fd: int, size: int, count: int) -> bytes:
    """Step 2: the end record and the central directory bytes; ZIP64 and comments are refused."""
    end_off = size - END_SIZE
    (sig, disk, cd_disk, entries_disk, entries, cd_size, cd_off, comment) = END_FMT.unpack(
        _pread(fd, size, END_SIZE, end_off)
    )
    if sig != SIG_END:
        raise ZipFormatError("no end-of-central-directory record at the end of the zip")
    if comment != 0:
        raise ZipFormatError("the end record has a comment")
    if disk != 0 or cd_disk != 0:
        raise ZipFormatError("the zip spans several disks")
    if ZIP64_16 in (entries_disk, entries) or ZIP64_32 in (cd_size, cd_off):
        raise ZipFormatError("the end record holds a ZIP64 placeholder")
    # The locator (20 bytes) would sit right before the end record: a file of 22-41 bytes has no
    # room for one, so the check is skipped there and the exact parse refuses the file later.
    if size >= END_SIZE + ZIP64_LOCATOR_SIZE:
        if _pread(fd, size, 4, end_off - ZIP64_LOCATOR_SIZE) == SIG_ZIP64_LOCATOR:
            raise ZipFormatError("the zip has a ZIP64 end-of-central-directory locator")
    if entries_disk != entries:
        raise ZipFormatError(f"the end record counts {entries_disk} and {entries} entries")
    if entries != count:
        raise ZipFormatError(f"the zip has {entries} entries, {count} are expected")
    if cd_size > MAX_CD_BYTES:
        raise ZipFormatError(f"the central directory is {cd_size} bytes, limit is {MAX_CD_BYTES}")
    if cd_off + cd_size != end_off:
        raise ZipFormatError("the central directory does not end where the end record starts")
    return _pread(fd, size, cd_size, cd_off)


def parse_members(directory: bytes, cd_offset: int, members: dict, total_limit: int) -> list:
    """Step 3, central part: the entries, each checked against the table and the accepted form."""
    by_bytes = {name.encode("ascii"): name for name in members}
    found = []
    seen = set()
    total = 0
    pos = 0
    while pos < len(directory):
        if pos + CENTRAL_SIZE > len(directory):
            raise ZipFormatError("the central directory ends inside an entry")
        (sig, _made, system, version, flags, method, _time, _date, crc, csize, size, name_len,
         extra_len, comment_len, disk, _internal, external, offset) = CENTRAL_FMT.unpack_from(directory, pos)
        pos += CENTRAL_SIZE
        if sig != SIG_CENTRAL:
            raise ZipFormatError("a central directory entry has no signature")
        if pos + name_len + extra_len + comment_len > len(directory):
            raise ZipFormatError("the central directory ends inside an entry")
        name_raw = directory[pos : pos + name_len]
        pos += name_len + extra_len + comment_len
        name = by_bytes.get(name_raw)
        if name is None:
            raise MemberError(f"member name {_quote_bytes(name_raw)} is not one the artifact may hold")
        if name in seen:
            raise MemberError(f"duplicate member {name}")
        seen.add(name)
        if extra_len != 0 or comment_len != 0:
            raise ZipFormatError(f"{name}: extra field or comment in the central directory")
        if ZIP64_32 in (csize, size, offset):
            raise ZipFormatError(f"{name}: ZIP64 placeholder")
        if disk != 0:
            raise ZipFormatError(f"{name}: member on another disk")
        if flags & 0x1 or flags & 0x40:
            raise ZipFormatError(f"{name}: encrypted member")
        if flags != FLAG_DESCRIPTOR:
            raise ZipFormatError(f"{name}: flags {flags:#06x}, only {FLAG_DESCRIPTOR:#06x} is accepted")
        if method not in (METHOD_STORED, METHOD_DEFLATE):
            raise ZipFormatError(f"{name}: compression method {method} is not accepted")
        if version > MAX_VERSION_NEEDED:
            raise ZipFormatError(f"{name}: version needed {version} is above {MAX_VERSION_NEEDED}")
        if system != SYSTEM_UNIX:
            raise ZipFormatError(f"{name}: created by system {system}, only {SYSTEM_UNIX} is accepted")
        if not stat.S_ISREG(external >> 16):
            raise ZipFormatError(f"{name}: not a regular file (mode {external >> 16:#o})")
        if method == METHOD_STORED and csize != size:
            raise ZipFormatError(f"{name}: stored member with different sizes")
        limit = members[name]
        if size > limit:
            raise MemberError(f"{name}: declared size {size} is over the limit {limit}")
        total += size
        if total > total_limit:
            raise MemberError(f"the members' declared sizes are over the artifact limit {total_limit}")
        found.append(Member(name, limit, version, flags, method, crc, csize, size, offset))
    if len(found) != len(members):
        raise ZipFormatError(f"the central directory holds {len(found)} entries, {len(members)} are expected")
    return found


def check_layout(fd: int, size: int, found: list, cd_offset: int) -> None:
    """Step 3, local part: contiguous coverage from offset 0, local headers and descriptors."""
    expected = 0
    for member in sorted(found, key=lambda m: m.offset):
        if member.offset != expected:
            raise ZipFormatError(
                f"{member.name}: local header at {member.offset}, expected at {expected} (gap or overlap)"
            )
        if member.end > cd_offset:
            raise ZipFormatError(f"{member.name}: runs past the central directory")
        expected = member.end
    if expected != cd_offset:
        raise ZipFormatError("bytes between the last member and the central directory")
    for member in found:
        (sig, version, flags, method, _time, _date, crc, csize, usize, name_len, extra_len) = LOCAL_FMT.unpack(
            _pread(fd, size, LOCAL_SIZE, member.offset)
        )
        if sig != SIG_LOCAL:
            raise ZipFormatError(f"{member.name}: no local header signature")
        if (version, flags, method) != (member.version, member.flags, member.method):
            raise ZipFormatError(f"{member.name}: the local header differs from the central directory (version, flags or method)")
        if crc != 0 or csize != 0 or usize != 0:
            raise ZipFormatError(f"{member.name}: the local header holds a CRC or size, the descriptor must")
        if extra_len != 0 or name_len != len(member.name_bytes):
            raise ZipFormatError(f"{member.name}: the local header has an extra field or another name length")
        if _pread(fd, size, name_len, member.offset + LOCAL_SIZE) != member.name_bytes:
            raise ZipFormatError(f"{member.name}: the local name differs from the central name")
        (dsig, dcrc, dcsize, dsize) = DESCRIPTOR_FMT.unpack(
            _pread(fd, size, DESCRIPTOR_SIZE, member.data_start + member.csize)
        )
        if dsig != SIG_DESCRIPTOR:
            raise ZipFormatError(f"{member.name}: the data descriptor has no signature")
        if (dcrc, dcsize, dsize) != (member.crc, member.csize, member.size):
            raise ZipFormatError(f"{member.name}: the data descriptor differs from the central directory")


class _Writer:
    """Counts and checksums what is written to one output file; refuses more than declared."""

    def __init__(self, fd: int, member: Member):
        self.fd = fd
        self.member = member
        self.written = 0
        self.crc = 0

    def write(self, data: bytes) -> None:
        if not data:
            return
        if self.written + len(data) > self.member.size:
            raise MemberError(f"{self.member.name}: more data than declared ({self.member.size} bytes)")
        view = memoryview(data)
        while view:
            try:
                count = os.write(self.fd, view)
            except OSError as exc:
                raise OutputError(f"cannot write {self.member.name}: {_quote(str(exc))}") from exc
            view = view[count:]
        self.written += len(data)
        self.crc = zlib.crc32(data, self.crc)

    def finish(self) -> None:
        if self.written != self.member.size:
            raise MemberError(
                f"{self.member.name}: less data than declared ({self.written} of {self.member.size} bytes)"
            )
        if self.crc != self.member.crc:
            raise MemberError(f"{self.member.name}: CRC mismatch")


def _copy_member(fd: int, size: int, member: Member, writer: _Writer) -> None:
    """Step 5: the member's exact compressed range, in pieces, through the bounded inflate loop."""
    pos = member.data_start
    end = pos + member.csize
    if member.method == METHOD_STORED:
        while pos < end:
            piece = _pread(fd, size, min(READ_PIECE_BYTES, end - pos), pos)
            pos += len(piece)
            writer.write(piece)
        return
    inflater = zlib.decompressobj(-15)
    try:
        while pos < end:
            piece = _pread(fd, size, min(READ_PIECE_BYTES, end - pos), pos)
            pos += len(piece)
            writer.write(inflater.decompress(piece, OUT_CHUNK_BYTES))
            # The input the output bound held back is drained before the next piece is read.
            while inflater.unconsumed_tail and not inflater.eof:
                writer.write(inflater.decompress(inflater.unconsumed_tail, OUT_CHUNK_BYTES))
            if inflater.eof:
                # A finished decompressor is never fed again: it would keep the input in unused_data.
                if inflater.unused_data or inflater.unconsumed_tail or pos < end:
                    raise MemberError(f"{member.name}: data after the end of the deflate stream")
        # Output the bound left inside the decompressor, with no input left.
        while not inflater.eof:
            pending = inflater.decompress(b"", OUT_CHUNK_BYTES)
            if not pending:
                break
            writer.write(pending)
    except zlib.error as exc:
        raise MemberError(f"{member.name}: malformed deflate data: {_quote(str(exc))}") from exc
    if not inflater.eof:
        raise MemberError(f"{member.name}: deflate stream has no end")


def _remove_created(files: list, directory: str, created_directory: bool) -> list:
    """Remove only what this run created; returns the removal errors."""
    errors = []
    for path in reversed(files):
        try:
            os.unlink(path)
        except FileNotFoundError:
            pass
        except OSError as exc:
            errors.append(f"cannot remove {_quote(path)}: {_quote(str(exc))}")
    if created_directory:
        try:
            os.rmdir(directory)
        except OSError as exc:
            errors.append(f"cannot remove {_quote(directory)}: {_quote(str(exc))}")
    return errors


def write_members(fd: int, size: int, found: list, directory: str, created: list) -> None:
    """Steps 4-5: a fresh output directory, each member written to its table name with O_EXCL.

    `created` receives the directory flag and the files as they appear, so the caller can clean up.
    """
    try:
        os.mkdir(directory, DIR_MODE)
    except OSError as exc:
        raise OutputError(f"cannot create {_quote(directory)}: {_quote(str(exc))}") from exc
    created.append(("dir", directory))
    for member in found:
        path = os.path.join(directory, member.name)
        write_member(fd, size, member, path, created)


def write_member(fd: int, size: int, member: Member, path: str, created: list) -> None:
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_CLOEXEC | getattr(os, "O_NOFOLLOW", 0)
    try:
        out_fd = os.open(path, flags, FILE_MODE)
    except OSError as exc:
        raise OutputError(f"cannot create {_quote(path)}: {_quote(str(exc))}") from exc
    created.append(("file", path))
    failed = True
    try:
        writer = _Writer(out_fd, member)
        _copy_member(fd, size, member, writer)
        writer.finish()
        os.fchmod(out_fd, FILE_MODE)
        failed = False
    except OSError as exc:
        raise OutputError(f"cannot write {_quote(path)}: {_quote(str(exc))}") from exc
    finally:
        try:
            os.close(out_fd)
        except OSError as exc:
            # A close error never hides the error that is already on its way.
            if not failed:
                raise OutputError(f"cannot close {_quote(path)}: {_quote(str(exc))}") from exc


def unzip(artifact: str, temp_root: str) -> str:
    """Unpack the artifact; returns the line to print. Raises UnzipError (the caller exits 1)."""
    output_name, members, total_limit = artifact_table()[artifact]
    max_zip = total_limit + total_limit // 1024 + ZIP_OVERHEAD_BYTES
    zip_path = check_download(temp_root, artifact, max_zip)
    output_dir = os.path.join(temp_root, output_name)
    flags = os.O_RDONLY | os.O_CLOEXEC | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(zip_path, flags)
    except OSError as exc:
        raise DownloadLayoutError(f"cannot open {_quote(zip_path)}: {_quote(str(exc))}") from exc
    created: list = []
    try:
        try:
            info = os.fstat(fd)
        except OSError as exc:
            raise DownloadLayoutError(f"cannot read {_quote(zip_path)}: {_quote(str(exc))}") from exc
        if not stat.S_ISREG(info.st_mode) or info.st_size < END_SIZE or info.st_size > max_zip:
            raise DownloadLayoutError(f"{_quote(zip_path)} changed while it was opened")
        size = info.st_size
        directory = read_central_directory(fd, size, len(members))
        cd_offset = size - END_SIZE - len(directory)
        found = parse_members(directory, cd_offset, members, total_limit)
        check_layout(fd, size, found, cd_offset)
        try:
            write_members(fd, size, found, output_dir, created)
        except UnzipError as exc:
            _clean_after(exc, created)
            raise
        # The input is closed before the commit, so a close error is still a refusal.
        closing, fd = fd, -1
        try:
            os.close(closing)
        except OSError as exc:
            error = OutputError(f"cannot close {_quote(zip_path)}: {_quote(str(exc))}")
            _clean_after(error, created)
            raise error from exc
        try:
            os.unlink(zip_path)
        except OSError as exc:
            error = OutputError(f"cannot remove {_quote(zip_path)}: {_quote(str(exc))}")
            _clean_after(error, created)
            raise error from exc
    finally:
        if fd >= 0:
            try:
                os.close(fd)
            except OSError:
                pass  # the error that is already on its way is the one to report
    # The commit point is behind us: the outputs are complete and checked, so they stay whatever follows.
    total_bytes = sum(member.size for member in found)
    try:
        os.rmdir(os.path.dirname(zip_path))
    except OSError as exc:
        raise OutputError(f"cleanup after commit failed: {_quote(str(exc))}") from exc
    return f"unzipped {artifact}: {len(found)} files, {total_bytes} bytes"


def _clean_after(error: UnzipError, created: list) -> None:
    """Remove what this run created; the removal errors are added to the message of `error`."""
    files = [path for kind, path in created if kind == "file"]
    directories = [path for kind, path in created if kind == "dir"]
    problems = _remove_created(files, directories[0] if directories else "", bool(directories))
    if problems:
        error.args = (f"{error}; cleanup also failed: {'; '.join(problems)}",)


def main(argv=None, env=None) -> int:
    env = os.environ if env is None else env
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("artifact", choices=ARTIFACT_NAMES)
    args = parser.parse_args(argv)
    try:
        line = unzip(args.artifact, check_temp_root(env.get(ENV_TEMP_ROOT, "")))
        try:
            sys.stdout.write(line + "\n")
            sys.stdout.flush()
        except OSError as exc:
            raise OutputError(f"cleanup after commit failed: {_quote(str(exc))}") from exc
    except UnzipError as exc:
        print(f"sonar_artifact_unzip: {type(exc).__name__}: {exc}", file=sys.stderr)
        return EXIT_FAILURE
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
