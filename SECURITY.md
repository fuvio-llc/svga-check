# Security

svga-check is made to open files from strangers. These are security problems, and we want to know about them:

- a file that crashes it, keeps it busy without end, or makes it use far more memory than the limits in `src/core/limits.ts`
  allow
- a file or a file name that writes control characters to the terminal, markup to the page or the job summary, or commands
  to the GitHub Actions log
- anything that makes the web page send data

Please report them privately: on GitHub, open the **Security** tab of this repository and choose **Report a vulnerability**.
Do not open a public issue. You will get an answer within a week.

Only the latest version gets fixes.
