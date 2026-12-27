# Security

The kernel is designed to make no network requests: built pages carry a `default-src 'none'` Content-Security-Policy and
the test suites abort and count every non-document request. If you find a way for a built page, a worker, or an embedded
copy to contact the network, or a way for a crafted model file, model pack or host HTML to execute code or corrupt a
host file, please report it privately through GitHub's "Report a vulnerability" (Security tab) rather than a public issue.

Model files and host HTML files are treated as untrusted data; reports about parsing them are in scope.
